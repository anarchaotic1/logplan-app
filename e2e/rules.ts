import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { isPhone } from './helpers';

/** The accessibility rules every screen is held to: axe, names, targets of 48 px on a phone, and text of 12 px or more. */
export async function axe(page: Page, where: string) {
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
  return r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${where}: ${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(' | ')}`);
}
export async function targetsAndText(page: Page, where: string) {
  const problems = await page.evaluate((phone) => {
    const out: string[] = [];
    const vis = (el: Element) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && r.bottom > 0 && r.top < innerHeight; };
    document.querySelectorAll('button, a[href], [role=button], [role=checkbox], [role=slider], input:not([type=hidden]), select, textarea').forEach((el) => {
      if (!vis(el) || el.closest('[inert]')) return;
      const name = (el.getAttribute('aria-label') || (el as HTMLElement).innerText || (el as HTMLInputElement).placeholder || el.closest('label')?.textContent || '').trim();
      if (!name) out.push(`no accessible name: ${el.outerHTML.slice(0, 90)}`);
      if (!phone) return;
      const inLabel = (el as HTMLInputElement).type === 'checkbox' || (el as HTMLInputElement).type === 'file';
      const r = (inLabel && el.closest('label') ? el.closest('label')! : el).getBoundingClientRect(); // a wrapping label is the real target
      const after = getComputedStyle(el, '::after');
      const grow = after.content !== 'none' && after.position === 'absolute' ? -2 * parseFloat(after.top || '0') : 0; // extended hit area
      const w = r.width, h = r.height + (grow > 0 ? grow : 0);
      if (Math.min(w, h) < 47.5) out.push(`small target ${Math.round(w)}x${Math.round(h)}: ${name.slice(0, 40)}`);
    });
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const seen = new Set<string>();
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const p = n.parentElement!; const t = (n.textContent || '').trim();
      if (!t || !vis(p) || p.closest('[aria-hidden=true], .sr, svg')) continue;
      const fs = parseFloat(getComputedStyle(p).fontSize);
      if (fs < 11.95 && !seen.has(t)) { seen.add(t); out.push(`text under 12 px (${fs}): ${t.slice(0, 30)}`); }
    }
    for (const t of document.querySelectorAll('svg text')) if (vis(t) && parseFloat(getComputedStyle(t).fontSize) * (t.closest('svg')!.getBoundingClientRect().width / (t.closest('svg') as SVGSVGElement).viewBox.baseVal.width || 1) < 9.5) out.push(`tiny svg text: ${t.textContent}`);
    if (document.querySelectorAll('h1').length !== 1 && !document.querySelector('[role=dialog]')) out.push(`expected one h1, found ${document.querySelectorAll('h1').length}`);
    if (!document.querySelector('main')) out.push('no main landmark');
    return out;
  }, isPhone());
  return problems.map((p) => `${where}: ${p}`);
}
