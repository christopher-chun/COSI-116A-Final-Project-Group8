// The preview host can fail to serve individual image requests. Retry the same
// repository asset directly from GitHub, once, including the poster of the demo.
(() => {
  const motivation = document.querySelector('.motivation-panel');
  const openMotivation = () => {
    if (location.hash === '#motivation') motivation.open = true;
  };
  openMotivation();
  window.addEventListener('hashchange', openMotivation);
  let wasOpen;
  window.addEventListener('beforeprint', () => {
    wasOpen = motivation.open;
    motivation.open = true;
  });
  window.addEventListener('afterprint', () => {
    motivation.open = wasOpen;
  });

  const source =
    'https://raw.githubusercontent.com/christopher-chun/COSI-116A-Final-Project-Group8/main/';
  for (const image of document.querySelectorAll('article img[src^="images/"]')) {
    const backup = new URL(image.getAttribute('src'), source).href;
    const retry = () => {
      if (image.src !== backup) image.src = backup;
    };
    image.addEventListener('error', retry, { once: true });
    if (image.complete && !image.naturalWidth) retry();
  }

  const video = document.querySelector('video[poster^="images/"]');
  if (video) {
    bindDemoChapters(video);
    const poster = new Image();
    poster.onerror = () => {
      video.poster = new URL(video.getAttribute('poster'), source).href;
    };
    poster.src = video.poster;
  }
  // Python's static server and some preview hosts ignore HTTP byte ranges.
  // Only fetch the full recording when a requested jump cannot be streamed.
  async function seekableCopy(source) {
    // A paused media request can hold the cache entry open while the player waits.
    const url = new URL(source);
    url.searchParams.set('chapters', '1');
    const response = await fetch(url);
    if (!response.ok) throw new Error('Demo download failed');
    return URL.createObjectURL(await response.blob());
  }

  // The timestamps point into the actual four-person recording, including its title card.
  function bindDemoChapters(video) {
    const buttons = document.querySelectorAll('.demo-chapters button');
    const status = document.getElementById('playback-status');
    let localCopy;
    let latestRequest = 0;
    for (const button of buttons) {
      button.addEventListener('click', async () => {
        status.hidden = true;
        const start = Number(button.dataset.start);
        const request = ++latestRequest;
        video.scrollIntoView({ block: 'center' });
        try {
          const ranges = video.seekable;
          if (start && (!ranges.length || ranges.end(ranges.length - 1) < start)) {
            video.pause();
            status.hidden = false;
            status.textContent = 'Loading the selected chapter…';
            localCopy ??= seekableCopy(video.querySelector('source').src);
            const url = await localCopy;
            if (request !== latestRequest) return;
            if (video.src !== url) video.src = url;
            status.hidden = true;
          }
          video.currentTime = start;
          await video.play();
        } catch (error) {
          if (request !== latestRequest || error.name === 'AbortError') return;
          if (!video.src) localCopy = undefined;
          status.hidden = false;
          status.textContent = 'Press Play in the video or use the download link to watch the demo.';
        }
      });
    }
    video.addEventListener('timeupdate', () => {
      const current = [...buttons]
        .filter((button) => Number(button.dataset.start) <= video.currentTime)
        .at(-1);
      for (const button of buttons)
        button.setAttribute('aria-current', button === current ? 'true' : 'false');
    });
  }
})();
