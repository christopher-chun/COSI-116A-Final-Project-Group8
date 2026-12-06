// The preview host can fail to serve individual image requests. Retry the same
// repository asset directly from GitHub, once, including the poster of the demo.
(() => {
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
    const poster = new Image();
    poster.onerror = () => {
      video.poster = new URL(video.getAttribute('poster'), source).href;
    };
    poster.src = video.poster;
  }
})();
