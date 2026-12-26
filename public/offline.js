// The page that could not open is loaded again when the connection returns. Something that was being sent is never sent twice.
if (!document.body.classList.contains('sent')) {
  document.getElementById('again').addEventListener('click', () => location.reload());
  addEventListener('online', () => location.reload());
}
