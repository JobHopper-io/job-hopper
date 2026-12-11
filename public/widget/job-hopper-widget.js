/*
 * Job-Hopper search widget (prototype).
 *
 *   <script src="https://job-hopper.io/widget/job-hopper-widget.js" async></script>
 *
 * Renders a small "Find visa-friendly jobs" box right after the script tag (or inside
 * <div data-job-hopper-widget></div> if the page has one). Submitting opens Job-Hopper in a
 * new tab tagged utm_source=widget, utm_medium=embed, utm_campaign=<embedding site's host>.
 * No cookies, no beacon, no tracking beyond those UTM parameters.
 */
(function (root) {
  'use strict';

  /** The Job-Hopper URL a search opens. Empty fields are left out. */
  function buildSearchUrl(base, role, location, host) {
    var url = new URL('/register', base);
    var r = String(role || '').trim().slice(0, 100);
    var l = String(location || '').trim().slice(0, 100);
    if (r) url.searchParams.set('role', r);
    if (l) url.searchParams.set('location', l);
    url.searchParams.set('utm_source', 'widget');
    url.searchParams.set('utm_medium', 'embed');
    url.searchParams.set('utm_campaign', String(host || 'unknown').toLowerCase().slice(0, 100));
    return url.href;
  }

  root.JobHopperWidget = { buildSearchUrl: buildSearchUrl };

  var doc = root.document;
  if (!doc) return;
  var script = doc.currentScript;
  var base = script && script.src ? new URL(script.src).origin : 'https://job-hopper.io';

  var host = doc.querySelector('[data-job-hopper-widget]');
  if (!host) {
    host = doc.createElement('div');
    if (script && script.parentNode) script.parentNode.insertBefore(host, script.nextSibling);
    else doc.body.appendChild(host);
  }

  // Shadow DOM keeps the embedding site's CSS out of the box and ours out of theirs.
  var shadow = host.attachShadow ? host.attachShadow({ mode: 'open' }) : host;
  shadow.innerHTML =
    '<style>' +
    ':host{all:initial}' +
    '.jh{font:14px/1.4 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#1f2937;' +
    'max-width:320px;border:1px solid #e5e7eb;border-radius:12px;padding:16px;background:#fff;' +
    'box-shadow:0 1px 3px rgba(0,0,0,.08)}' +
    '.jh h2{font-size:16px;margin:0 0 4px}' +
    '.jh p{margin:0 0 12px;color:#6b7280;font-size:13px}' +
    '.jh label{display:block;font-size:12px;font-weight:600;margin:8px 0 4px}' +
    '.jh input{box-sizing:border-box;width:100%;padding:8px 10px;border:1px solid #d1d5db;' +
    'border-radius:8px;font:inherit}' +
    '.jh button{margin-top:12px;width:100%;padding:10px;border:0;border-radius:8px;' +
    'background:#4f46e5;color:#fff;font:inherit;font-weight:600;cursor:pointer}' +
    '.jh button:focus-visible,.jh input:focus-visible{outline:2px solid #4f46e5;outline-offset:2px}' +
    '.jh small{display:block;margin-top:8px;color:#9ca3af;font-size:11px}' +
    '</style>' +
    '<form class="jh" role="search" aria-label="Find visa-friendly jobs on Job-Hopper">' +
    '<h2>Find visa-friendly jobs</h2>' +
    '<p>Open roles near you, with sponsorship signals for each employer.</p>' +
    '<label for="jh-role">Role</label>' +
    '<input id="jh-role" name="role" placeholder="e.g. Data analyst" autocomplete="off">' +
    '<label for="jh-location">Location</label>' +
    '<input id="jh-location" name="location" placeholder="e.g. Austin, TX or Remote" autocomplete="off">' +
    '<button type="submit">Search on Job-Hopper</button>' +
    '<small>Opens job-hopper.io in a new tab.</small>' +
    '</form>';

  shadow.querySelector('form').addEventListener('submit', function (event) {
    event.preventDefault();
    var form = event.currentTarget;
    var href = buildSearchUrl(base, form.role.value, form.location.value, root.location.hostname);
    root.open(href, '_blank', 'noopener');
  });
})(typeof window !== 'undefined' ? window : globalThis);
