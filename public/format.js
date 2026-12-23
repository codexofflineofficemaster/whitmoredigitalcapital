// The marks a message can hold, on top of **bold** and [links](/page). Used by the website itself and by the reply box, so both show the same.
export const FONTS = { arial: ['Arial', 'Arial,sans-serif'], verdana: ['Verdana', 'Verdana,sans-serif'], trebuchet: ['Trebuchet', '"Trebuchet MS",sans-serif'], georgia: ['Georgia', 'Georgia,serif'], times: ['Times', '"Times New Roman",serif'], courier: ['Courier', '"Courier New",monospace'] };
export const SIZES = { small: ['Small', '2'], large: ['Large', '5'], huge: ['Very large', '6'] };
export const COLORS = { red: ['Red', '#a3200d'], orange: ['Orange', '#8f4300'], green: ['Green', '#0b5f35'], blue: ['Blue', '#0b469b'], purple: ['Purple', '#6a1b9a'], grey: ['Grey', '#4b5f61'] };
const KIND = { font: ['face', FONTS], size: ['size', SIZES], color: ['color', COLORS] }, TAG = { i: 'em', u: 'u', s: 's' };
/** One line of text, already safe for HTML. Only the names above can become a font, a size or a colour. */
export const inline = (s) => s
  .replace(/\{(font|size|color):(\w+)\}(.*?)\{\/\1\}/g, (_m, k, v, t) => { const [attr, list] = KIND[k]; const o = Object.hasOwn(list, v) && list[v]; return o ? `<font ${attr}="${o[1].replace(/"/g, '&quot;')}">${inline(t)}</font>` : inline(t); })
  .replace(/\{([ius])\}(.+?)\{\/\1\}/g, (_m, k, t) => `<${TAG[k]}>${t}</${TAG[k]}>`)
  .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
  .replace(/\[([^\]]+)\]\(((?:https?:\/\/|\/|mailto:)[^\s)]+)\)/g, '<a href="$2">$1</a>');
/** Takes the marks out and leaves the words. **Bold** and links stay, because plain text has always shown those its own way. */
export const unmark = (s) => String(s).replace(/\{(?:font|size|color):\w+\}|\{\/?[ius]\}|\{\/(?:font|size|color)\}/g, '');
