//! Copies an output into a Vulkan image that wgpu does not know: the texture that the operator app
//! opens (shared.rs). It stands apart from that Windows code so its test runs on every Vulkan card.

use crate::Output;
use ash::vk;
use wgpu::hal::api::Vulkan;

/// Two command buffers, to submit together and in this order: wgpu makes `output` ready to be copied,
/// then Vulkan copies it. wgpu panics when one encoder gets its own commands and raw ones, and that
/// ended the whole engine at the first monitor on every Windows computer with Vulkan video (#22).
///
/// # Safety
/// `image` belongs to the Vulkan device under `device`, is RGBA8 and as large as `output`, and
/// lives until `done` is called.
pub(crate) unsafe fn to_image(
    device: &wgpu::Device,
    output: &Output,
    api: &ash::Device,
    family: u32,
    image: vk::Image,
    done: impl FnOnce() + Send + 'static,
) -> [wgpu::CommandBuffer; 2] {
    let mut ready = device.create_command_encoder(&Default::default());
    ready.transition_resources(
        std::iter::empty(),
        std::iter::once(wgpu::TextureTransition {
            texture: &output.target,
            selector: None,
            state: wgpu::TextureUses::COPY_SRC,
        }),
    );
    let color = vk::ImageSubresourceRange::default()
        .aspect_mask(vk::ImageAspectFlags::COLOR)
        .level_count(1)
        .layer_count(1);
    let layer = vk::ImageSubresourceLayers::default()
        .aspect_mask(vk::ImageAspectFlags::COLOR)
        .layer_count(1);
    let region = vk::ImageCopy::default()
        .src_subresource(layer)
        .dst_subresource(layer)
        .extent(vk::Extent3D { width: output.width, height: output.height, depth: 1 });
    let barrier = vk::ImageMemoryBarrier::default().image(image).subresource_range(color);
    let acquire = barrier
        .src_queue_family_index(vk::QUEUE_FAMILY_EXTERNAL)
        .dst_queue_family_index(family)
        .old_layout(vk::ImageLayout::UNDEFINED)
        .new_layout(vk::ImageLayout::TRANSFER_DST_OPTIMAL)
        .dst_access_mask(vk::AccessFlags::TRANSFER_WRITE);
    let release = barrier
        .src_queue_family_index(family)
        .dst_queue_family_index(vk::QUEUE_FAMILY_EXTERNAL)
        .old_layout(vk::ImageLayout::TRANSFER_DST_OPTIMAL)
        .new_layout(vk::ImageLayout::GENERAL)
        .src_access_mask(vk::AccessFlags::TRANSFER_WRITE);
    let mut encoder = device.create_command_encoder(&Default::default());
    // SAFETY: same Vulkan device, byte-compatible RGBA8 images. wgpu tracks the source. Only this
    // encoder touches the target, discarding its old contents after the other reader finished.
    unsafe {
        let src = output.target.as_hal::<Vulkan>().unwrap().raw_handle();
        encoder.as_hal_mut::<Vulkan, _, _>(|raw| {
            let cmd = raw.unwrap().raw_handle();
            let (top, transfer, bottom) = (
                vk::PipelineStageFlags::TOP_OF_PIPE,
                vk::PipelineStageFlags::TRANSFER,
                vk::PipelineStageFlags::BOTTOM_OF_PIPE,
            );
            let none = vk::DependencyFlags::empty();
            api.cmd_pipeline_barrier(cmd, top, transfer, none, &[], &[], &[acquire]);
            api.cmd_copy_image(
                cmd,
                src,
                vk::ImageLayout::TRANSFER_SRC_OPTIMAL,
                image,
                vk::ImageLayout::TRANSFER_DST_OPTIMAL,
                &[region],
            );
            api.cmd_pipeline_barrier(cmd, transfer, bottom, none, &[], &[], &[release]);
        });
    }
    encoder.on_submitted_work_done(done);
    [ready.finish(), encoder.finish()]
}

#[cfg(all(test, target_os = "linux"))]
mod tests {
    use super::*;
    use crate::Renderer;
    use std::sync::{Arc, atomic::{AtomicBool, Ordering}};

    #[test]
    fn the_operator_app_gets_the_picture_of_the_output() {
        let r = Renderer::for_slide_check(include_bytes!("../../assets/fonts/NotoSans-Black.ttf").to_vec(), false);
        eprintln!("{}", r.adapter());
        let (width, height) = (64, 32);
        let out = r.offscreen_output(width, height);
        let theirs = r.device.create_texture(&wgpu::TextureDescriptor {
            label: None,
            size: wgpu::Extent3d { width, height, depth_or_array_layers: 1 },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba8Unorm,
            usage: wgpu::TextureUsages::COPY_SRC | wgpu::TextureUsages::COPY_DST,
            texture_binding_view_dimension: None,
            view_formats: &[],
        });
        let read = r.device.create_buffer(&wgpu::BufferDescriptor {
            label: None,
            size: u64::from(width * height * 4),
            usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
            mapped_at_creation: false,
        });
        // A picture on the output. The buffer is cleared, so wgpu keeps what the raw copy puts there.
        let mut draw = r.device.create_command_encoder(&Default::default());
        let red = wgpu::LoadOp::Clear(wgpu::Color { r: 1., g: 0., b: 1., a: 1. });
        drop(crate::begin_load(&mut draw, &out.target.create_view(&Default::default()), red));
        draw.clear_buffer(&read, 0, None);

        let done = Arc::new(AtomicBool::new(false));
        let told = done.clone();
        // SAFETY: every handle comes from this device and lives until the wait below.
        let (copy, back) = unsafe {
            let hal = r.device.as_hal::<Vulkan>().expect("a Vulkan card");
            let (api, family) = (hal.raw_device().clone(), hal.queue_family_index());
            drop(hal);
            let image = theirs.as_hal::<Vulkan>().unwrap().raw_handle();
            let buffer = read.as_hal::<Vulkan>().unwrap().raw_handle();
            let copy = to_image(&r.device, &out, &api, family, image, move || told.store(true, Ordering::Release));
            let mut back = r.device.create_command_encoder(&Default::default());
            back.as_hal_mut::<Vulkan, _, _>(|raw| {
                let cmd = raw.unwrap().raw_handle();
                let (top, transfer, host) = (
                    vk::PipelineStageFlags::TOP_OF_PIPE,
                    vk::PipelineStageFlags::TRANSFER,
                    vk::PipelineStageFlags::HOST,
                );
                let none = vk::DependencyFlags::empty();
                let color = vk::ImageAspectFlags::COLOR;
                let theirs = vk::ImageMemoryBarrier::default()
                    .image(image)
                    .subresource_range(vk::ImageSubresourceRange::default().aspect_mask(color).level_count(1).layer_count(1))
                    .src_queue_family_index(vk::QUEUE_FAMILY_EXTERNAL)
                    .dst_queue_family_index(family)
                    .old_layout(vk::ImageLayout::GENERAL)
                    .new_layout(vk::ImageLayout::TRANSFER_SRC_OPTIMAL)
                    .dst_access_mask(vk::AccessFlags::TRANSFER_READ);
                let cleared = vk::MemoryBarrier::default()
                    .src_access_mask(vk::AccessFlags::TRANSFER_WRITE)
                    .dst_access_mask(vk::AccessFlags::TRANSFER_WRITE);
                let written = cleared.dst_access_mask(vk::AccessFlags::HOST_READ);
                let region = vk::BufferImageCopy::default()
                    .image_subresource(vk::ImageSubresourceLayers::default().aspect_mask(color).layer_count(1))
                    .image_extent(vk::Extent3D { width, height, depth: 1 });
                api.cmd_pipeline_barrier(cmd, top | transfer, transfer, none, &[cleared], &[], &[theirs]);
                api.cmd_copy_image_to_buffer(cmd, image, vk::ImageLayout::TRANSFER_SRC_OPTIMAL, buffer, &[region]);
                api.cmd_pipeline_barrier(cmd, transfer, host, none, &[written], &[], &[]);
            });
            (copy, back.finish())
        };
        r.queue.submit([draw.finish()].into_iter().chain(copy).chain([back]));
        read.slice(..).map_async(wgpu::MapMode::Read, |mapped| mapped.unwrap());
        r.wait();
        assert!(done.load(Ordering::Acquire));
        let pixels = read.slice(..).get_mapped_range().unwrap();
        assert!(pixels.chunks_exact(4).all(|p| p == [255, 0, 255, 255]), "first pixel {:?}", &pixels[..4]);
    }
}
