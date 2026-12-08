import { requestExpandedMode } from '@devvit/web/client';
import type { CardResponse } from './shared/protocol.ts';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

for (const [id, entry] of [['play', 'game'], ['friend', 'friend']] as const) {
  $(id).addEventListener('click', event => {
    try {
      requestExpandedMode(event, entry);
    } catch {
      location.href = `${entry === 'game' ? 'index' : 'friend'}.html`;
    }
  });
}

fetch('/api/card').then(r => (r.ok ? (r.json() as Promise<CardResponse>) : null)).then(card => {
  if (!card) return;
  const date = new Date(card.date + 'T00:00:00Z');
  $('month').textContent = MONTHS[date.getUTCMonth()]!;
  $('day').textContent = String(date.getUTCDate());
  $('number').textContent = `DAY ${card.edition}`;
  $('boss').textContent = card.boss;
  $('taunt').textContent = card.taunt;
  const meta = [
    card.streak > 1 ? `🔥 <b>${card.streak}</b>-day streak` : '',
    card.players ? `<b>${card.players.toLocaleString()}</b> played · <b>${card.winners.toLocaleString()}</b> won` : 'Be the first to play today',
    card.yesterday ? `Yesterday's ace: <b>u/${card.yesterday.ace}</b> · ${card.yesterday.spent} coins` : '',
  ].filter(Boolean);
  $('meta').innerHTML = meta.map(m => `<span>${m}</span>`).join('');
}).catch(() => undefined);
