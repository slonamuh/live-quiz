// A student's phone answers a case, and the student sees "Answer sent".
// After the last answer voting closes within a second and the message goes. So the page itself notes that it was shown:
// a test that looks for it later, on a slow or busy computer, would miss it.
module.exports = async function send(s, sure = true) {
  await s.evaluate(() => {
    window.__sent = false; if (window.__watch) window.__watch.disconnect();
    window.__watch = new MutationObserver(() => { const m = document.querySelector('.dock .msg'); if (m && m.textContent.includes('Answer sent')) window.__sent = true; });
    window.__watch.observe(document.body, { childList: true, subtree: true, characterData: true });
  });
  await s.click(`button[data-sure="${sure ? 1 : 0}"]`);
  await s.waitForFunction(() => window.__sent, null, { timeout: 10000 });
};
