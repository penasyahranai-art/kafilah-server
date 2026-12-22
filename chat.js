'use strict';
// Saringan obrolan di server: semua pesan dibersihkan di sini sebelum diteruskan ke pemain lain.
const BAD = ['anjing','bangsat','babi','kontol','memek','goblok','tolol','bajingan','brengsek','jancok','kampret','sialan','keparat','bego','ngentot','perek','lonte','pelacur','tai','asu','fuck','shit','bitch','asshole','bastard','dick','cunt','slut','whore','nigger','nigga','faggot','retard','porn','sex'];
const LEET = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', '$': 's' };
function cleanChat(t) {
  let s = String(t == null ? '' : t).normalize('NFKC').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60);
  // tautan dan alamat tidak boleh dikirim
  s = s.replace(/(https?:\/\/|www\.)\S+/gi, '***').replace(/\b[\w-]+\.(com|net|org|io|id|xyz|me|gg|ly|co)\b\S*/gi, '***');
  const norm = s.toLowerCase().replace(/[013457@$]/g, c => LEET[c]);
  for (const w of BAD) { const re = new RegExp('(?<![a-z])' + w.split('').join('[\\W_]*') + (w.length <= 3 ? '(?![a-z])' : '\\w*'), 'gi'); let m; while ((m = re.exec(norm))) { s = s.slice(0, m.index) + '*'.repeat(m[0].length) + s.slice(m.index + m[0].length); } }
  return s;
}
module.exports = { cleanChat };
