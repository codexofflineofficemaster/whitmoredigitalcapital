// There is no connection here, so the words in other languages are part of this file. A language that is missing gets English.
const WORDS = {
  es: ["No tiene conexión", "No mostramos saldos sin conexión, porque podrían estar desactualizados. Esta página se abre sola cuando vuelva la conexión.", "Intentar de nuevo", "Se perdió la conexión mientras enviaba algo.", "Puede que nos haya llegado o no. Cuando vuelva la conexión, revise su cuenta antes de enviarlo otra vez.", "Abrir mi cuenta"],
  pt: ["Você está offline", "Não mostramos saldos sem conexão, porque podem estar desatualizados. Esta página abre sozinha quando a conexão voltar.", "Tentar novamente", "A conexão caiu enquanto você enviava algo.", "Pode ter chegado até nós ou não. Quando a conexão voltar, confira sua conta antes de enviar de novo.", "Abrir minha conta"],
  fr: ["Vous êtes hors ligne", "Nous n'affichons pas les soldes sans connexion, car ils pourraient ne plus être à jour. Cette page se rouvre seule au retour de la connexion.", "Réessayer", "La connexion a été perdue pendant un envoi.", "Il nous est peut-être parvenu, ou non. Au retour de la connexion, vérifiez votre compte avant de renvoyer.", "Ouvrir mon compte"],
  de: ["Sie sind offline", "Ohne Verbindung zeigen wir keine Guthaben, weil sie veraltet sein könnten. Diese Seite öffnet sich von selbst, sobald Sie wieder online sind.", "Erneut versuchen", "Die Verbindung ging verloren, während Sie etwas gesendet haben.", "Es ist vielleicht angekommen, vielleicht nicht. Sehen Sie in Ihrem Konto nach, bevor Sie es noch einmal senden.", "Mein Konto öffnen"],
};
const lang = location.pathname.match(/^\/([a-z]{2})(?=\/|$)/)?.[1], words = Object.hasOwn(WORDS, lang) && WORDS[lang];
if (words) {
  document.documentElement.lang = lang; document.title = words[0];
  ['h1', '.if-open p', '#again', '.if-sent b', '.if-sent span', '.if-sent a'].forEach((s, i) => { document.querySelector(s).textContent = words[i]; });
}
// The page that could not open is loaded again when the connection returns. Something that was being sent is never sent twice.
if (!document.body.classList.contains('sent')) {
  document.getElementById('again').addEventListener('click', () => location.reload());
  addEventListener('online', () => location.reload());
}
