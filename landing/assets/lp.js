// Shared by /1 and /2. Per-page values come from <body data-page data-campaign>.
// TODO: replace with TrafficJunky's real click-id URL param once known.
var TJ_CLICK_PARAM = 'tj_click_id';
var EVENTS_URL = 'https://imekpzzvylngpoagcdow.supabase.co/functions/v1/landing-events';
var REGISTER_URL = 'https://job-hopper.io/register';

(function () {
  var page = document.body.dataset.page;
  var attr = {};
  try { attr = JSON.parse(sessionStorage.getItem('lp_attr') || '{}'); } catch { /* storage blocked */ }

  var q = new URLSearchParams(location.search);
  var map = { utm_source: 'utm_source', utm_medium: 'utm_medium', utm_campaign: 'utm_campaign', utm_content: 'utm_content', tj_click_id: TJ_CLICK_PARAM };
  for (var k in map) { var v = q.get(map[k]); if (v) attr[k] = v.slice(0, 200); }
  try { sessionStorage.setItem('lp_attr', JSON.stringify(attr)); } catch { /* storage blocked */ }

  function track(event) {
    var body = JSON.stringify({
      page: page, event: event,
      tj_click_id: attr.tj_click_id || null,
      utm_campaign: attr.utm_campaign || null,
      utm_content: attr.utm_content || null
    });
    // A string body goes as text/plain: a CORS-simple request, no preflight.
    if (navigator.sendBeacon) navigator.sendBeacon(EVENTS_URL, body);
  }

  var cta = new URL(REGISTER_URL);
  cta.searchParams.set('utm_source', 'trafficjunky');
  cta.searchParams.set('utm_medium', 'paid');
  cta.searchParams.set('utm_campaign', attr.utm_campaign || document.body.dataset.campaign);
  cta.searchParams.set('utm_content', attr.utm_content || page); // the ad, when TJ passes it
  cta.searchParams.set('lp', page);
  if (attr.tj_click_id) cta.searchParams.set('tj_click_id', attr.tj_click_id);
  document.querySelectorAll('.cta').forEach(function (a) {
    a.href = cta.href;
    a.addEventListener('click', function () { track('cta_click'); });
  });

  track('page_view');

  var v = document.getElementById('v');
  var soundBtn = document.getElementById('sound');
  var playBtn = document.getElementById('play');
  var sent = {};
  var last = 0;
  function once(event) { if (!sent[event]) { sent[event] = 1; track(event); } }

  function startWithSound() {
    soundBtn.hidden = playBtn.hidden = true;
    v.muted = false;
    last = 0; // the seek below isn't a loop wrap
    v.currentTime = 0;
    v.play();
    once('video_unmuted');
  }
  soundBtn.addEventListener('click', startWithSound);
  playBtn.addEventListener('click', startWithSound);

  // Small pause + mute controls, shown once the video is actually playing.
  var ctl = document.getElementById('ctl');
  var pp = document.getElementById('pp');
  var mute = document.getElementById('mute');
  pp.addEventListener('click', function () { if (v.paused) v.play(); else v.pause(); });
  mute.addEventListener('click', function () { v.muted = !v.muted; });
  function syncControls() {
    ctl.classList.toggle('paused', v.paused);
    ctl.classList.toggle('sound', !v.muted);
    pp.setAttribute('aria-label', v.paused ? 'Play video' : 'Pause video');
    mute.setAttribute('aria-label', v.muted ? 'Turn sound on' : 'Turn sound off');
    if (!v.muted) { soundBtn.hidden = true; once('video_unmuted'); }
  }
  ['play', 'pause', 'volumechange'].forEach(function (e) { v.addEventListener(e, syncControls); });
  v.addEventListener('playing', function () { ctl.hidden = false; });

  // Mobile sticky CTA (hidden by CSS on desktop): on while neither page CTA is on screen.
  var sticky = document.getElementById('sticky');
  if ('IntersectionObserver' in window) {
    var onScreen = new Set();
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) { if (e.isIntersecting) onScreen.add(e.target); else onScreen.delete(e.target); });
      sticky.hidden = onScreen.size > 0;
    });
    document.querySelectorAll('.cta-wrap .cta, .again .cta').forEach(function (a) { io.observe(a); });
  }

  v.addEventListener('playing', function () { once('video_started'); });
  // The video loops, so 'ended' never fires: complete = time wrapped back to the start.
  v.addEventListener('timeupdate', function () {
    var t = v.currentTime, d = v.duration;
    if (d && t / d >= 0.5) once('video_50');
    if (sent.video_50 && t < last - 1) once('video_complete');
    last = t;
  });

  // Autoplay blocked (iOS low-power mode, data saver): leave the poster up with a play button.
  var p = v.play();
  if (p && p.then) p.then(function () { if (v.muted) soundBtn.hidden = false; }, function () { playBtn.hidden = false; });
  else soundBtn.hidden = false;
})();
