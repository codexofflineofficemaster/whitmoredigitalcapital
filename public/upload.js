// Sends one chosen file straight to the server, then shows the page again.
for (const form of document.querySelectorAll('[data-upload]')) {
  const input = form.querySelector('input[type=file]'), button = form.querySelector('button'), status = form.querySelector('[role=status]'), max = Number(form.dataset.upload);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const file = input.files[0], kind = form.querySelector('select')?.value;
    if (!file || file.size > max) { status.textContent = `Choose a PDF, JPEG or PNG file of up to ${Math.floor(max / 1048576)} MB.`; return; }
    button.disabled = true; status.textContent = 'Uploading…';
    try {
      const r = await fetch(kind ? `${form.action}/${kind}` : form.action, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file, credentials: 'same-origin', redirect: 'error' });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'The file was not accepted. Please try again.');
      location.reload();
    } catch (e) { status.textContent = e.message; button.disabled = false; }
  });
}
