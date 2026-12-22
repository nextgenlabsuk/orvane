/* Hivora — the little green dot that marks an item you share with your partner (shopping, chores, key dates, notes). */
export function makeSharedDot(DM) {
  const { Account } = DM; const { esc } = DM.helpers;
  /** HTML for the dot, or '' when the item is not shared (or the person is no longer in a circle). */
  function sharedDot(item) {
    const c = Account && Account.circle;
    if (!c || !item || !item.circleId || item.circleId !== c.id) return '';
    const others = (c.members || []).filter((m) => !m.me);
    const name = (others[0] && others[0].name) || 'your partner';
    const mine = !item.ownerId || (c.members || []).some((m) => m.me && m.id === item.ownerId);
    const label = mine ? `Shared with ${name}` : `Added by ${name}`;
    // The partner's own items carry their initial (Luke, 22 Dec: "I almost deleted the musculoskeletal thinking it was
    // old when Sonya shared it with me"). A plain dot was too easy to miss. Photos would need a database change.
    const initial = mine ? '' : esc(  // drawn by CSS (::after) so it stays out of the item's text
      (Array.from(name.trim())[0] || '?').toUpperCase());
    return `<span class="shared-dot${mine ? '' : ' shared-dot--theirs'}" role="img" aria-label="${esc(label)}" title="${esc(label)}"${initial ? ` data-i="${initial}"` : ''}></span>`;
  }
  /** "Sonya" when the partner added this item, else ''. */
  sharedDot.addedBy = (item) => {
    const c = Account && Account.circle;
    if (!c || !item || !item.circleId || item.circleId !== c.id || !item.ownerId) return '';
    if ((c.members || []).some((m) => m.me && m.id === item.ownerId)) return '';
    const o = (c.members || []).find((m) => m.id === item.ownerId) || (c.members || []).find((m) => !m.me);
    return (o && o.name) || 'Your partner';
  };
  return sharedDot;
}
