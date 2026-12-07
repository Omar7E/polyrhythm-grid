// Question generators for the quiz-style modes.
import { COUNTRIES, BY_CODE, shuffle, isState, type Country } from '../../shared/core';
import type { GameSettings } from '../../shared/modes';
import { fmtBig, poolFor, density } from '../lib/pools';

export interface Choice { key: string; label: string; flag?: string }
export interface Question {
  code: string;
  prompt: { kind: 'flag' | 'shape' | 'map' | 'text'; text: string; code?: string; sub?: string };
  /** Multiple choice options; for typed answers, `accept` lists the right strings. */
  choices?: Choice[];
  flagChoices?: boolean;
  answer: string;
  accept: string[];
  answerLabel: string;
  explain?: string;
}

type Rand = () => number;

/** Distractors: prefer countries from the same subregion, then region, then anywhere. */
function similar(c: Country, pool: Country[], n: number, rand: Rand, ok: (x: Country) => boolean = () => true): Country[] {
  const others = pool.filter((x) => x.code !== c.code && ok(x));
  const tiers = [
    others.filter((x) => x.subregion === c.subregion),
    others.filter((x) => x.region === c.region && x.subregion !== c.subregion),
    others.filter((x) => x.region !== c.region),
  ];
  const out: Country[] = [];
  for (const t of tiers) for (const x of shuffle(t, rand)) {
    if (out.length >= n) break;
    if (rand() < 0.8 || t === tiers[2]) out.push(x);
  }
  while (out.length < n) {
    const x = others[Math.floor(rand() * others.length)];
    if (!x) break;
    if (!out.includes(x)) out.push(x);
  }
  return out.slice(0, n);
}

const countryChoices = (c: Country, pool: Country[], rand: Rand, n = 4): Choice[] =>
  shuffle([c, ...similar(c, pool, n - 1, rand)], rand).map((x) => ({ key: x.code, label: x.name, flag: x.code }));

const nameAccept = (c: Country) => [c.name, ...c.alt];

export function quizPool(modeId: string, s: GameSettings): Country[] {
  switch (modeId) {
    case 'capitals': case 'capitalsrev': return poolFor(s, (c) => c.capital.length > 0 && !!c.capital[0]);
    case 'outlines': return poolFor(s, (c) => c.hasShape && c.area > 300);
    default: return poolFor(s);
  }
}

export function makeQuestion(modeId: string, c: Country, pool: Country[], s: GameSettings, rand: Rand): Question {
  const typed = s.answer === 'type';
  switch (modeId) {
    case 'flags': return {
      code: c.code, prompt: { kind: 'flag', text: 'Which country or territory is this?', code: c.code },
      choices: typed ? undefined : countryChoices(c, pool, rand), answer: c.code, accept: nameAccept(c), answerLabel: c.name,
    };
    case 'flagpick': return {
      code: c.code, prompt: { kind: 'text', text: c.name, sub: 'Pick the flag' },
      choices: countryChoices(c, pool, rand, 6), flagChoices: true, answer: c.code, accept: [], answerLabel: c.name,
    };
    case 'outlines': return {
      code: c.code, prompt: { kind: 'shape', text: 'Whose outline is this?', code: c.code },
      choices: typed ? undefined : countryChoices(c, pool, rand), answer: c.code, accept: nameAccept(c), answerLabel: c.name,
    };
    case 'spotlight': return {
      code: c.code, prompt: { kind: 'map', text: 'Name the highlighted place', code: c.code },
      choices: typed ? undefined : countryChoices(c, pool, rand), answer: c.code, accept: nameAccept(c), answerLabel: c.name,
    };
    case 'capitals': {
      const others = similar(c, pool, 3, rand, (x) => !!x.capital[0] && x.capital[0] !== c.capital[0]);
      return {
        code: c.code, prompt: { kind: 'text', text: `What is the capital of ${c.name}?`, code: c.code },
        choices: typed ? undefined : shuffle([c, ...others], rand).map((x) => ({ key: x.code, label: x.capital[0] })),
        answer: c.code, accept: c.capital, answerLabel: c.capital.join(' / '),
        explain: c.capital.length > 1 ? `${c.name} has ${c.capital.length} capitals: ${c.capital.join(', ')}.` : undefined,
      };
    }
    case 'capitalsrev': return {
      code: c.code, prompt: { kind: 'text', text: `${c.capital[0]} is the capital of…`, sub: 'Capital city' },
      choices: typed ? undefined : countryChoices(c, pool, rand), answer: c.code, accept: nameAccept(c), answerLabel: c.name,
    };
    default: return trivia(c, pool, rand);
  }
}

// ---------- Fact Frenzy ----------
const CONTINENTS = ['Africa', 'Antarctica', 'Asia', 'Europe', 'North America', 'Oceania', 'South America'];
const opt = (key: string, label = key, flag?: string): Choice => ({ key, label, flag });

function trivia(c: Country, pool: Country[], rand: Rand): Question {
  const makers: (() => Question | null)[] = [
    () => {
      if (!c.currencies.length) return null;
      const cur = c.currencies[0];
      const others = shuffle([...new Set(COUNTRIES.flatMap((x) => x.currencies.map((y) => y.name)))].filter((n) => !c.currencies.some((y) => y.name === n)), rand).slice(0, 3);
      return base(c, `What currency is used in ${c.name}?`, shuffle([cur.name, ...others], rand).map((n) => opt(n, cap(n))), cur.name, cap(cur.name),
        `${cap(cur.name)} (${cur.code}${cur.symbol ? `, ${cur.symbol}` : ''}).`);
    },
    () => {
      if (!c.languages.length) return null;
      const lang = c.languages[Math.floor(rand() * c.languages.length)];
      const others = shuffle([...new Set(COUNTRIES.flatMap((x) => x.languages))].filter((l) => !c.languages.includes(l)), rand).slice(0, 3);
      return base(c, `Which of these is an official language of ${c.name}?`, shuffle([lang, ...others], rand).map((l) => opt(l)), lang, lang,
        `Official languages: ${c.languages.join(', ')}.`);
    },
    () => base(c, `Which side of the road do people drive on in ${c.name}?`, [opt('left', '⬅️ Left'), opt('right', 'Right ➡️')], c.drive, c.drive === 'left' ? 'Left' : 'Right'),
    () => {
      if (!c.calling || COUNTRIES.filter((x) => x.calling === c.calling).length > 1) return null;
      return withCountries(c, pool, rand, `Which country has the dialling code ${c.calling}?`);
    },
    () => {
      if (!c.tld || COUNTRIES.filter((x) => x.tld === c.tld).length > 1) return null;
      return withCountries(c, pool, rand, `Whose internet domain ends in ${c.tld}?`);
    },
    () => base(c, `Is ${c.name} landlocked?`, [opt('yes', 'Yes, no coastline'), opt('no', 'No, it has a coast')], c.landlocked ? 'yes' : 'no', c.landlocked ? 'Yes' : 'No'),
    () => {
      const cont = c.continents[0];
      const others = shuffle(CONTINENTS.filter((x) => !c.continents.includes(x)), rand).slice(0, 3);
      return base(c, `Which continent is ${c.name} in?`, shuffle([cont, ...others], rand).map((x) => opt(x)), cont, c.continents.join(' / '));
    },
    () => {
      if (!c.demonym) return null;
      const others = similar(c, pool, 3, rand, (x) => !!x.demonym && x.demonym !== c.demonym).map((x) => x.demonym!);
      if (others.length < 3) return null;
      return base(c, `What is someone from ${c.name} called?`, shuffle([c.demonym, ...others], rand).map((d) => opt(d)), c.demonym, c.demonym);
    },
    () => {
      if (!c.borders.length) return null;
      const nb = BY_CODE[c.borders[Math.floor(rand() * c.borders.length)]];
      const others = similar(c, pool, 3, rand, (x) => !c.borders.includes(x.code));
      return base(c, `Which of these shares a land border with ${c.name}?`, shuffle([nb, ...others], rand).map((x) => opt(x.code, x.name, x.code)), nb.code, nb.name,
        `${c.name} borders ${c.borders.map((b) => BY_CODE[b]?.name).join(', ')}.`);
    },
    () => {
      const o = similar(c, pool, 1, rand, (x) => Math.abs(Math.log((x.population + 1) / (c.population + 1))) > 0.15)[0];
      if (!o) return null;
      const win = c.population > o.population ? c : o;
      return base(c, 'Which has more people?', shuffle([c, o], rand).map((x) => opt(x.code, x.name, x.code)), win.code, win.name,
        `${c.name}: ${fmtBig(c.population)} · ${o.name}: ${fmtBig(o.population)}`);
    },
    () => {
      const o = similar(c, pool, 1, rand, (x) => Math.abs(Math.log((x.area + 1) / (c.area + 1))) > 0.15)[0];
      if (!o) return null;
      const win = c.area > o.area ? c : o;
      return base(c, 'Which is larger by area?', shuffle([c, o], rand).map((x) => opt(x.code, x.name, x.code)), win.code, win.name,
        `${c.name}: ${fmtBig(c.area)} km² · ${o.name}: ${fmtBig(o.area)} km²`);
    },
    () => {
      if (!c.native || c.native.length > 40) return null;
      return withCountries(c, pool, rand, `Which place calls itself “${c.native}”?`);
    },
    () => {
      if (!c.sovereign) return null;
      const sov = BY_CODE[c.sovereign];
      const others = shuffle(['GB', 'FR', 'US', 'NL', 'DK', 'AU', 'NZ', 'NO', 'CN', 'FI'].filter((x) => x !== sov.code), rand).slice(0, 3).map((x) => BY_CODE[x]);
      return base(c, `${c.name} is linked to which country?`, shuffle([sov, ...others], rand).map((x) => opt(x.code, x.name, x.code)), sov.code, sov.name, c.status + '.');
    },
    () => {
      const d = density(c);
      if (!d) return null;
      const o = similar(c, pool, 1, rand, (x) => x.area > 0 && Math.abs(Math.log((density(x) + 1) / (d + 1))) > 0.3)[0];
      if (!o) return null;
      const win = d > density(o) ? c : o;
      return base(c, 'Which is more densely populated?', shuffle([c, o], rand).map((x) => opt(x.code, x.name, x.code)), win.code, win.name,
        `${c.name}: ${Math.round(d)} /km² · ${o.name}: ${Math.round(density(o))} /km²`);
    },
  ];
  for (let tries = 0; tries < 30; tries++) {
    const q = makers[Math.floor(rand() * makers.length)]();
    if (q) return q;
  }
  return withCountries(c, pool, rand, `Which of these has the capital ${c.capital[0] ?? '—'}?`);
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
function base(c: Country, text: string, choices: Choice[], answer: string, answerLabel: string, explain?: string): Question {
  return { code: c.code, prompt: { kind: 'text', text, code: c.code }, choices, answer, accept: [], answerLabel, explain };
}
function withCountries(c: Country, pool: Country[], rand: Rand, text: string): Question {
  return { code: c.code, prompt: { kind: 'text', text }, choices: countryChoices(c, pool, rand), answer: c.code, accept: [], answerLabel: c.name };
}

export const statesOnly = (list: Country[]) => list.filter(isState);
