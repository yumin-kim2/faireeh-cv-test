(() => {
  'use strict';
  // Set at build time. No query string or referrer can choose the parent.
  const memberOrigin = 'https://n-7y5plnqhwzcuveioblevusliwataxyi53aju5mq-0lu-script.googleusercontent.com';
  const byId = id => document.getElementById(id);
  const button = byId('submit'), picker = byId('picker'), area = byId('area');
  let port, file, timer, revision = 0, submitting = false, finished = false;
  let localTest = false, dryRun = false, checking = false, uncertain = false;
  const errors = {
    expired: 'Your session expired. Sign in again to check your application.',
    ineligible: 'Only Tier 2 members can apply. Sign in again to see your current tier.',
    invalid: 'Choose one valid PDF no larger than 10 MB.',
    busy: 'The membership service is busy. Please try again in a moment.',
    memberId: 'We could not verify your membership. Please contact the lab.',
    superseded: 'A newer CV is on file. This PDF did not replace it.',
    read: 'Could not read the file. Choose the PDF again.',
    pending: 'Receipt is not confirmed. Keep this PDF selected and check again before replacing it.',
    unavailable: 'We could not confirm your submission. Check your profile before trying again.'
  };

  function controls() {
    picker.disabled = submitting || finished || uncertain;
    picker.tabIndex = file ? -1 : 0;
    byId('drop').hidden = !!file;
    byId('attached').hidden = !file;
    byId('remove').disabled = byId('replace').disabled = picker.disabled;
    byId('back').disabled = submitting;
    button.hidden = finished;
    button.disabled = !file || submitting || checking;
    button.textContent = submitting ? 'Submitting…' : uncertain ? 'Check receipt' : localTest ? 'Test submission' : 'Submit CV';
    byId('filename').textContent = file ? file.name : '';
    byId('size').textContent = file ? Math.ceil(file.size / 1024).toLocaleString('en-US') + ' KB' : '';
  }

  function error(message) {
    byId('error').textContent = message;
    byId('error').hidden = !message;
  }

  function status(message) {
    byId('status').textContent = message;
    byId('status').hidden = !message;
  }

  async function choose(files) {
    if (!port || submitting || finished || uncertain) return;
    const next = files[0], count = files.length;
    picker.value = '';
    if (!count) return;
    const current = ++revision;
    file = null;
    checking = true;
    error('');
    controls();
    try {
      if (count !== 1 || !/\.pdf$/i.test(next.name) ||
          next.size < 10 || next.size > 10 * 1024 * 1024 ||
          (next.type && !['application/pdf','application/octet-stream'].includes(next.type))) {
        return error(errors.invalid);
      }
      const [header, tail] = await Promise.all([next.slice(0,5).text(), next.slice(-1024).text()]);
      if (current !== revision) return;
      if (header !== '%PDF-' || !tail.includes('%%EOF')) return error(errors.invalid);
      file = next;
    } catch {
      if (current === revision) error(errors.read);
    } finally {
      if (current === revision) {
        checking = false;
        controls();
        (file ? byId('replace') : picker).focus({ preventScroll: true });
      }
    }
  }

  function finish(code) {
    if (!submitting) return;
    clearTimeout(timer);
    submitting = false;
    status('');
    if ((code === 'submitted' && !dryRun) || (code === 'verified' && dryRun)) {
      finished = true;
      file = null;
      byId('editor').hidden = true;
      byId('status').classList.add('done');
      status(dryRun
        ? 'Development verified your test PDF. No application was created. Your membership has not changed.'
        : localTest
        ? 'Test complete. A Tier 3 application would now await review. Nothing was sent to Jotform or Google Drive.'
        : 'Your CV was received. Your Tier 3 application is awaiting review. Your membership stays at Tier 2 until approval.');
      byId('status').focus();
    } else {
      if (code === 'pending') uncertain = true;
      if (code === 'expired' || code === 'ineligible' || code === 'superseded' || code === 'timeout') {
        finished = true;
      }
      error(Object.hasOwn(errors,code) ? errors[code] : errors.unavailable);
    }
    controls();
  }

  function send() {
    if (!port || !file || checking || submitting || finished) return;
    submitting = true;
    error('');
    controls();
    status(localTest ? 'Checking the sample PDF…' : 'Checking your submission…');
    const reader = new FileReader();
    const current = ++revision;
    timer = setTimeout(() => finish('timeout'),125000);
    reader.onerror = reader.onabort = () => finish('read');
    reader.onload = () => {
      if (current !== revision || !submitting || !port) return;
      try {
        const data = reader.result.split(',')[1];
        if (!data || data.length !== 4 * Math.ceil(file.size/3)) return finish('read');
        // The session, applicant identity, original filename and target folder are not submission fields.
        port.postMessage({ type:'submit', size:file.size, pdfBase64:data });
      } catch { finish('read'); }
    };
    try { reader.readAsDataURL(file); } catch { finish('read'); }
  }

  function start(channel) {
    port = channel;
    let active = false;
    port.onmessage = event => {
      const msg = event.data;
      if (!msg) return;
      if (msg.type === 'result' && active) return finish(msg.status);
      if (active || msg.type !== 'profile' || msg.tier !== 'Active' ||
          ![msg.name, msg.email, msg.memberId].every(x => typeof x === 'string' && x.trim())) return;
      active = true;
      localTest = msg.test === true;
      dryRun = localTest && msg.verifyOnly === true;
      byId('who').textContent = byId('fullName').textContent = msg.name;
      byId('email').textContent = msg.email;
      byId('member').textContent = msg.memberId;
      byId('signed').hidden = byId('application').hidden = false;
      byId('gate').hidden = true;
      byId('notice').textContent = dryRun
        ? 'Development connection test. Use a fictional PDF only. The server checks the file without saving it, sending email or changing your membership.'
        : localTest
        ? 'Local preview. Use a fictional PDF only. This test does not send email or save files to Jotform or Google Drive.'
        : 'Development test only. Use a PDF without personal information. Your membership stays at Tier 2 until approval.';
      if (msg.pending) status('An application is awaiting review. A different PDF will replace the previous submission once received.');
      controls();
      byId('title').focus({preventScroll:true});
      if (typeof ResizeObserver !== 'undefined') {
        new ResizeObserver(() => port?.postMessage({ type:'resize', height:Math.ceil(document.querySelector('main').getBoundingClientRect().height) })).observe(document.querySelector('main'));
      }
    };
    port.onmessageerror = () => finish('timeout');
    port.postMessage({type:'ready'});
  }

  picker.addEventListener('change', () => choose(picker.files));
  byId('replace').onclick = () => picker.click();
  byId('remove').onclick = () => {
    ++revision;
    checking = false;
    file = null;
    picker.value = '';
    error('');
    controls();
    picker.focus();
  };
  for (const type of ['dragover','drop']) document.addEventListener(type, event => event.preventDefault());
  area.ondragover = () => { if (!picker.disabled) area.classList.add('over'); };
  area.ondragleave = () => area.classList.remove('over');
  area.ondrop = event => { area.classList.remove('over'); choose(event.dataTransfer.files); };
  button.onclick = send;
  byId('back').onclick = () => { if (!submitting) port?.postMessage({type:'back'}); };
  window.addEventListener('pagehide', () => {
    ++revision;
    clearTimeout(timer);
    port?.close();
    port = file = null;
    byId('application').hidden = byId('signed').hidden = true;
    byId('gate').hidden = false;
    for (const id of ['fullName','who','email','member','filename','size']) byId(id).textContent = '';
  });
  function connect(event) {
    if (window === window.parent || event.source !== window.parent ||
        event.origin !== memberOrigin || event.data?.type !== 'FAIREEH_CV_CONNECT_V1' ||
        event.ports?.length !== 1 || port) return;
    window.removeEventListener('message',connect);
    start(event.ports[0]);
  }
  window.addEventListener('message', connect);
})();
