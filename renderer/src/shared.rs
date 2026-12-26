//! A monitor can skip GPU readback when Vulkan and Flutter can open the same
//! D3D11 texture. Only one frame is in flight. The core publishes the handle
//! after queue completion and waits for the reader's GPU acknowledgement.
use super::{Output, Renderer, vulkan_copy::to_image};
use ash::{khr::external_memory_win32, vk};
use std::sync::{
    Arc, OnceLock,
    atomic::{AtomicBool, Ordering},
    mpsc,
};
use wgpu::hal::api::Vulkan;
use windows::{
    Win32::{
        Foundation::{HMODULE, LUID},
        Graphics::{
            Direct3D::D3D_DRIVER_TYPE_UNKNOWN,
            Direct3D11::*,
            Dxgi::{Common::*, *},
        },
    },
    core::Interface,
};

pub(super) type Device = Arc<OnceLock<Option<ID3D11Device>>>;
const KMT: vk::ExternalMemoryHandleTypeFlags = vk::ExternalMemoryHandleTypeFlags::D3D11_TEXTURE_KMT;
const FORMAT: vk::Format = vk::Format::R8G8B8A8_UNORM;

struct Image {
    api: ash::Device,
    family: u32,
    image: vk::Image,
    memory: vk::DeviceMemory,
    handle: u64,
    // Legacy shared handles live exactly as long as their D3D resource.
    _texture: ID3D11Texture2D,
    _device: wgpu::Device,
    done: AtomicBool,
}

impl Drop for Image {
    fn drop(&mut self) {
        // SAFETY: the completion callback holds the last reference while copying.
        unsafe {
            self.api.destroy_image(self.image, None);
            self.api.free_memory(self.memory, None);
        }
    }
}

fn open_device(id: [u8; 8]) -> Option<ID3D11Device> {
    let luid = LUID {
        LowPart: u64::from_le_bytes(id) as u32,
        HighPart: (i64::from_le_bytes(id) >> 32) as i32,
    };
    // SAFETY: choose the very same hardware adapter, with multithreading enabled.
    unsafe {
        let factory: IDXGIFactory4 = CreateDXGIFactory1().ok()?;
        let adapter: IDXGIAdapter = factory.EnumAdapterByLuid(luid).ok()?;
        let mut device = None;
        D3D11CreateDevice(
            &adapter,
            D3D_DRIVER_TYPE_UNKNOWN,
            HMODULE::default(),
            D3D11_CREATE_DEVICE_FLAG(0),
            None,
            D3D11_SDK_VERSION,
            Some(&mut device),
            None,
            None,
        )
        .ok()?;
        device
    }
}

impl Image {
    fn create(device: &wgpu::Device, pool: &Device, width: u32, height: u32) -> Option<Self> {
        // SAFETY: borrow wgpu handles only with the device alive. The external
        // image and dedicated allocation are ours, never registered with wgpu.
        unsafe {
            let hal = device.as_hal::<Vulkan>()?;
            if !hal
                .enabled_device_extensions()
                .contains(&external_memory_win32::NAME)
            {
                return None;
            }
            if hal.shared_instance().instance_api_version() < vk::API_VERSION_1_1 {
                return None;
            }
            let instance = hal.shared_instance().raw_instance();
            let physical = hal.raw_physical_device();
            let api = hal.raw_device();
            let mut id = vk::PhysicalDeviceIDProperties::default();
            instance.get_physical_device_properties2(
                physical,
                &mut vk::PhysicalDeviceProperties2::default().push_next(&mut id),
            );
            if id.device_luid_valid == 0 {
                return None;
            }
            let mut external =
                vk::PhysicalDeviceExternalImageFormatInfo::default().handle_type(KMT);
            let mut caps = vk::ExternalImageFormatProperties::default();
            let usage = vk::ImageUsageFlags::TRANSFER_DST;
            instance
                .get_physical_device_image_format_properties2(
                    physical,
                    &vk::PhysicalDeviceImageFormatInfo2::default()
                        .format(FORMAT)
                        .ty(vk::ImageType::TYPE_2D)
                        .tiling(vk::ImageTiling::OPTIMAL)
                        .usage(usage)
                        .push_next(&mut external),
                    &mut vk::ImageFormatProperties2::default().push_next(&mut caps),
                )
                .ok()?;
            if !caps
                .external_memory_properties
                .external_memory_features
                .contains(vk::ExternalMemoryFeatureFlags::IMPORTABLE)
            {
                return None;
            }
            let d3d = pool.get_or_init(|| open_device(id.device_luid)).as_ref()?;
            let desc = D3D11_TEXTURE2D_DESC {
                Width: width,
                Height: height,
                MipLevels: 1,
                ArraySize: 1,
                Format: DXGI_FORMAT_R8G8B8A8_UNORM,
                SampleDesc: DXGI_SAMPLE_DESC {
                    Count: 1,
                    Quality: 0,
                },
                Usage: D3D11_USAGE_DEFAULT,
                BindFlags: (D3D11_BIND_SHADER_RESOURCE | D3D11_BIND_RENDER_TARGET).0 as u32,
                MiscFlags: D3D11_RESOURCE_MISC_SHARED.0 as u32,
                ..Default::default()
            };
            let mut tex = None;
            d3d.CreateTexture2D(&desc, None, Some(&mut tex)).ok()?;
            let tex: ID3D11Texture2D = tex?;
            let handle = tex.cast::<IDXGIResource>().ok()?.GetSharedHandle().ok()?.0 as isize;
            let mut props = vk::MemoryWin32HandlePropertiesKHR::default();
            external_memory_win32::Device::new(instance, api)
                .get_memory_win32_handle_properties(KMT, handle, &mut props)
                .ok()?;
            let mut ext = vk::ExternalMemoryImageCreateInfo::default().handle_types(KMT);
            let info = vk::ImageCreateInfo::default()
                .push_next(&mut ext)
                .image_type(vk::ImageType::TYPE_2D)
                .format(FORMAT)
                .extent(vk::Extent3D {
                    width,
                    height,
                    depth: 1,
                })
                .mip_levels(1)
                .array_layers(1)
                .samples(vk::SampleCountFlags::TYPE_1)
                .tiling(vk::ImageTiling::OPTIMAL)
                .usage(usage);
            let image = api.create_image(&info, None).ok()?;
            let mut result = Self {
                api: api.clone(),
                family: hal.queue_family_index(),
                image,
                memory: vk::DeviceMemory::null(),
                handle: handle as u64,
                _texture: tex,
                _device: device.clone(),
                done: AtomicBool::new(false),
            };
            let req = api.get_image_memory_requirements(image);
            let types = props.memory_type_bits & req.memory_type_bits;
            if types == 0 {
                return None;
            }
            let mut import = vk::ImportMemoryWin32HandleInfoKHR::default()
                .handle_type(KMT)
                .handle(handle);
            let mut dedicated = vk::MemoryDedicatedAllocateInfo::default().image(image);
            let alloc = vk::MemoryAllocateInfo::default()
                .allocation_size(req.size)
                .memory_type_index(types.trailing_zeros())
                .push_next(&mut import)
                .push_next(&mut dedicated);
            result.memory = api.allocate_memory(&alloc, None).ok()?;
            api.bind_image_memory(image, result.memory, 0).ok()?;
            Some(result)
        }
    }

    fn copy(self: &Arc<Self>, output: &Output) -> [wgpu::CommandBuffer; 2] {
        let hold = self.clone();
        let done = move || hold.done.store(true, Ordering::Release);
        // SAFETY: the image was made on this device at the output's size, and `done` holds it.
        unsafe { to_image(&self._device, output, &self.api, self.family, self.image, done) }
    }
}

pub struct SharedPreview {
    opening: mpsc::Receiver<Option<Image>>,
    image: Option<Arc<Image>>,
    pending: bool,
}

pub enum SharedFrame {
    Opening,
    Unsupported,
    Busy,
    Draw([wgpu::CommandBuffer; 3]),
}

impl SharedPreview {
    pub fn open(r: &Renderer, out: &Output) -> Self {
        let (send, opening) = mpsc::channel();
        let (device, pool) = (r.device.clone(), r.preview_device.clone());
        let (width, height) = (out.width, out.height);
        let _ = std::thread::Builder::new()
            .name("monitor-dxgi".into())
            .spawn(move || {
                let _ = send.send(Image::create(&device, &pool, width, height));
            });
        Self {
            opening,
            image: None,
            pending: false,
        }
    }

    pub fn completed(&mut self, r: &Renderer) -> Option<u64> {
        if !self.pending {
            return None;
        }
        let image = self.image.as_ref()?;
        let _ = r.device.poll(wgpu::PollType::Poll);
        if !image.done.swap(false, Ordering::Acquire) {
            return None;
        }
        self.pending = false;
        Some(image.handle)
    }

    pub fn frame(
        &mut self,
        r: &mut Renderer,
        dst: &Output,
        src: &Output,
        stale: bool,
    ) -> SharedFrame {
        let mut first = false;
        if self.image.is_none() {
            match self.opening.try_recv() {
                Ok(Some(img)) => {
                    self.image = Some(Arc::new(img));
                    first = true;
                }
                Err(mpsc::TryRecvError::Empty) => return SharedFrame::Opening,
                _ => return SharedFrame::Unsupported,
            }
        }
        let image = self.image.as_ref().unwrap();
        if !self.pending && (first || stale) {
            self.pending = true;
            let [ready, copy] = image.copy(dst);
            return SharedFrame::Draw([r.compose_downscale(dst, src), ready, copy]);
        }
        SharedFrame::Busy
    }
}
