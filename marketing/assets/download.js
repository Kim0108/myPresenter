// The device only changes emphasis. A volunteer may be downloading for another computer.
const platform = navigator.userAgentData?.platform || navigator.platform || ''
if (/^Win/.test(platform)) document.documentElement.dataset.os = 'windows'
if (/^Mac/.test(platform) && navigator.maxTouchPoints < 2) document.documentElement.dataset.os = 'macos'
// A phone cannot run the app, so it sends the page to the computer that can.
if (/Android|iPhone|iPad/.test(navigator.userAgent) || (/^Mac/.test(platform) && navigator.maxTouchPoints > 1)) document.documentElement.dataset.os = 'phone'
const send = document.querySelector('.send button')
send.addEventListener('click', async () => {
  const url = location.origin + location.pathname
  try {
    if (navigator.share) return await navigator.share({ title: document.title, url })
    await navigator.clipboard.writeText(url)
    send.querySelector('span').textContent = send.dataset.done
  } catch (error) { if (error.name !== 'AbortError') prompt('', url) }
})
