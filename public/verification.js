// Upload the file directly to Whitmore from the customer's authenticated device.
for (const form of document.querySelectorAll('[data-evidence-upload]')) {
  const input=form.querySelector('input[type=file]'), button=form.querySelector('button'), status=form.querySelector('[role=status]');
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    const file=input.files[0];
    const max=Number(form.dataset.max||10);
    if(!file||file.size>max*1024*1024){status.textContent=`Choose a file up to ${max} MB.`;return;}
    button.disabled=true;status.textContent='Uploading…';
    try {
      const response=await fetch(form.action,{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:file,credentials:'same-origin',redirect:'error'});
      if(!response.ok){const data=await response.json().catch(()=>({}));throw new Error(data.error||'Upload was not accepted. Try again.');}
      window.location.reload();
    } catch(e){status.textContent=e.message;} finally {button.disabled=false;}
  });
}
