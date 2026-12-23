/** Guides written by AI: on request, or one a week from the team's list of topics. */
import { run, now, setting, setSetting, audit } from './db.js';
import { draftArticle } from './ai.js';

export const TOPICS = ['Basics', 'Investing', 'Lending', 'Trading', 'Risk', 'Safety', 'For companies'];
/** Published straight away only in auto mode, and only if the wording check found nothing. */
export async function writeGuide(topic, who = null) {
  const a = await draftArticle(topic), live = setting('job_marketing_mode') === 'auto' && !a.problems.length;
  const id = Number(run('INSERT INTO articles(slug,title,summary,topic,body,status,updated) VALUES(?,?,?,?,?,?,?)', a.slug, a.title, a.summary, TOPICS.includes(a.topic) ? a.topic : TOPICS[0], a.body, live ? 'published' : 'draft', now()).lastInsertRowid);
  audit(who, live ? 'AI published article' : 'AI drafted article', a.title);
  return id;
}
export const guideTopics = () => setting('guide_topics').split('\n').map((t) => t.trim()).filter(Boolean);
let writing = false;
export async function weeklyGuide(at = Date.now()) {
  const [topic] = guideTopics();
  if (writing || setting('guide_weekly') !== '1' || !topic || at < Number(setting('guide_next'))) return false;
  writing = true;
  setSetting('guide_next', at + 864e5); // If this try fails, the next is tomorrow.
  try {
    await writeGuide(topic);
    // The list may have been edited while the AI was writing, so only this topic is taken off.
    const left = guideTopics(), i = left.indexOf(topic); if (i >= 0) left.splice(i, 1);
    setSetting('guide_topics', left.join('\n')); setSetting('guide_next', at + 7 * 864e5);
    return true;
  } finally { writing = false; }
}
