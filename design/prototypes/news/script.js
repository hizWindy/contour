/*
  News, the clickable mockup (PLAN-V41 T4-1). Plain JavaScript, no build step: open index.html.
  Everything here is made up: the people, the companies, the sites and the numbers. Nothing is
  sent anywhere. "Today" is Wednesday 20 January 2027.
*/
'use strict'

const stage = document.querySelector('.stage')

/* ---- What is on the screen, and what you have pressed ------------------------------------------ */
const S = {
  screen: 'front',
  device: 'laptop',
  theme: 'light',
  hero: 'a',
  design: 'big',
  got: false,
  done: false,
  older: false,
  taken: {}, // story id: 'me' once you take it
  task: false, // the HubSpot task of a story you took
  research: null, // null, 'running' or 'ready'
  asked: false,
  asker: true, // on the story's page: you asked, or you are a colleague
  know: null, // a colleague's answer
  tab: 'write',
  menuOpen: false,
  posted: null, // the announcement you wrote, once it shows
  opened: false, // the number beside News goes once you have opened it
}

const SCREENS = [
  ['front', 'Front page'],
  ['designs', 'The five designs'],
  ['project', "A project's page"],
  ['story', 'A client story'],
  ['write', 'Write an announcement'],
  ['tv', 'The office screen'],
  ['quiet', 'A quiet day'],
]

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/* ---- Small parts ------------------------------------------------------------------------------- */
const esc = (text) =>
  String(text ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )
const icon = (name, size = '') =>
  `<svg class="i ${size}" aria-hidden="true"><use href="#i-${name}"></use></svg>`
/**
 * The contour lines, on a designed cover. A wide cover turns the drawing on its side and holds on to
 * its top right corner, where the lines are close, so the words sit on calm ground. On a phone the
 * cover is almost square, so it takes the top of the drawing as it is.
 */
function lines(view, most = 13, box = '250 0 650 270') {
  const own = !view
  const wide = own && !phone()
  if (own && !wide) view = '130 0 470 420'
  const paths = LINES.filter(([step]) => !own || step < most)
    .map(([step, path]) => `<path d="${path}" opacity="${(0.14 + (0.26 * step) / 13).toFixed(2)}"/>`)
    .join('')
  return `<svg class="lines" viewBox="${view ?? box}" preserveAspectRatio="xMaxYMin slice" aria-hidden="true"><g ${wide ? 'transform="matrix(0 -1 1 0 0 600)"' : ''}>${paths}</g></svg>`
}

const PHOTOS = {
  finished:
    'The finished office: a long oak table under lamps, desks by tall windows, and a green sofa at the back',
  before: 'The same room before: blue-grey carpet, desk partitions and filing cabinets under strip lights',
  table: 'A long oak table with stools, three lamps above it, and a bowl of lemons',
  lounge: 'A curved green sofa on a round rug, with a glass meeting room behind it',
  desks: 'Desks by tall windows, with plants at the end of each row',
  city: 'Office towers and two trees, seen from the street',
}
function photo(name, part = 1) {
  const small = S.device === 'phone'
  const sizes = small ? '390px' : `(max-width: 767px) 100vw, ${Math.round(part * 1120)}px`
  return `<img class="photo" src="photos/${name}-1600.jpg" srcset="photos/${name}-640.jpg 640w, photos/${name}-1600.jpg 1600w" sizes="${sizes}" width="1600" height="1067" alt="${esc(PHOTOS[name])}">`
}
/** A drawn face, so no real person's photo is in the mockup. */
const face = (height = '100%') => `<svg class="who-pic" style="height:${height}" viewBox="0 0 200 168" aria-hidden="true">
  <path d="M22 168c4-34 34-46 78-46s74 12 78 46z" fill="#5f693a"/>
  <path d="M82 104h36v24c-8 12-28 12-36 0z" fill="#ad7a55"/>
  <path d="M58 70c0-34 18-52 42-52s42 18 42 52c0 26-4 48-12 54H70c-8-6-12-28-12-54z" fill="#2e261f"/>
  <ellipse cx="100" cy="76" rx="29" ry="35" fill="#c48f68"/>
  <path d="M70 72c2-22 14-32 32-32 16 0 27 10 28 30-12-2-22-8-28-18-6 12-18 19-32 20z" fill="#2e261f"/>
  <path d="M88 92c6 7 18 7 24 0" fill="none" stroke="#7a4f34" stroke-width="2.5" stroke-linecap="round"/>
  <circle cx="89" cy="76" r="2.6" fill="#26231b"/><circle cx="111" cy="76" r="2.6" fill="#26231b"/>
  <circle cx="71" cy="90" r="3.4" fill="#d9a43a"/><circle cx="129" cy="90" r="3.4" fill="#d9a43a"/>
</svg>`

const KINDS = {
  big: ['Big news', 'megaphone'],
  win: ['Win', 'trophy'],
  welcome: ['Welcome', 'hand'],
  event: ['Event', 'calendar'],
  must: ['Must read', 'shield-alert'],
}
const kind = (type) => `<p class="kind">${icon(KINDS[type][1])} ${KINDS[type][0]}</p>`
const facts = (list) =>
  `<dl class="facts">${list.map(([n, l]) => `<div><dt>${esc(l)}</dt><dd>${esc(n)}</dd></div>`).join('')}</dl>`
const aiMark = (words) => `<p class="ai">${icon('cpu')} ${words}</p>`
const peopleList = (list) =>
  `<ul class="people">${list
    .map(
      ([name, job]) =>
        `<li><span class="initials" aria-hidden="true">${esc(name.slice(0, 2))}</span><div>${esc(name)}<small>${esc(job)}</small></div></li>`,
    )
    .join('')}</ul>`
const phone = () => stage.clientWidth < 768

/* ---- The app around the page --------------------------------------------------------------------- */
const MENU = [
  ['house', 'Home'],
  ['newspaper', 'News'],
  ['layout-dashboard', 'Reporting'],
  ['building-2', 'Companies'],
  ['telescope', 'Research'],
  ['briefcase', 'Deals'],
  ['calendar-days', 'Calendar'],
  ['headset', 'Assistant'],
  ['users-round', 'Strategy meeting'],
  ['target', 'Lead Finder'],
  ['hard-hat', 'Ops'],
  ['landmark', 'Finance'],
]
function frame(crumbs, page) {
  const count = S.opened ? 0 : S.screen === 'quiet' ? 1 : 3
  const rows = MENU.map(
    ([pic, name]) =>
      `<li><button class="row" data-do="${name === 'News' ? 'go' : 'menu'}" data-to="front" data-name="${name}" ${
        name === 'News' ? 'aria-current="page"' : ''
      } title="${name}">${icon(pic, 'l')}<span>${name}</span>${
        name === 'News' && count ? `<i class="count">${count}</i>` : ''
      }</button></li>`,
  ).join('')
  const running =
    S.research === 'running' ? `<button class="running" data-do="running">${icon('cpu')} Running: 1</button>` : ''
  return `<div class="app">
    <aside class="menu" aria-label="Menu">
      <p class="brand">Contour<small>Commercial Interiors</small></p>
      <nav><ul>${rows}</ul></nav>
      <div class="who"><span class="initials" aria-hidden="true">JS</span><div>Jo Sample<small>Admin</small></div></div>
    </aside>
    <div class="main" tabindex="-1">
      <header class="top"><button class="square" data-do="fold" aria-label="Show or hide the menu">${icon('panel-left')}</button>
        <div class="crumb">${crumbs
          .map((c, i) =>
            i === crumbs.length - 1
              ? `<b>${esc(c)}</b>`
              : `<button data-do="go" data-to="front">${esc(c)}</button>${icon('chevron-right')}`,
          )
          .join('')}</div>${running}</header>
      <main>${page}</main>
    </div>
    <div class="bottom"><button data-do="sheet">${icon('menu')} Menu</button></div>
  </div>`
}

/* ---- The five designs, each as it shows on the front page ------------------------------------------ */
const POSTS = {
  win: {
    type: 'win',
    head: 'Sample Labs has a new home',
    line: 'Their 140 people moved in on Monday. Three old floors became one bright one, with room to grow.',
    facts: [
      ['1,200 m²', 'Size'],
      ['14 weeks', 'On site'],
      ['Melbourne', 'City'],
    ],
    button: 'See the project',
    to: 'project',
    pic: 'finished',
  },
  big: {
    type: 'big',
    head: "We're opening in Perth",
    line: 'Our new studio opens its doors on 1 March. Come and see it.',
    button: 'Read it',
  },
  welcome: {
    type: 'welcome',
    name: 'Priya',
    face: true,
    head: 'Welcome, Priya',
    line: 'Senior designer, Melbourne. Starts on Monday.',
    button: 'Say hello',
  },
  event: {
    type: 'event',
    day: '22',
    month: 'Jan',
    week: 'Friday',
    head: 'Team lunch',
    time: '12:30 pm',
    place: 'Our kitchen, Melbourne',
    button: 'See the menu',
  },
  must: {
    type: 'must',
    head: 'New safety rule for site visits',
    line: 'From 1 February, sign in with the site manager before you pass the gate. It takes one minute.',
  },
}

function bigStory(post, version, attrs = '') {
  const p = post
  const button = p.button
    ? `<button class="btn main-act big" data-do="${p.to ? 'go' : 'open'}" data-to="${p.to ?? p.type}">${esc(p.button)} ${icon('arrow-right')}</button>`
    : ''
  if (!p.pic) {
    return `<section class="big-story cover-only" ${attrs}><div class="cover">${lines()}${kind(p.type)}
      <h2 class="hero-t">${esc(p.head)}</h2><p class="lead">${esc(p.line)}</p></div>
      <div class="after">${button}<p class="cap">${esc(p.by ?? 'From Sam, Monday')}</p></div></section>`
  }
  const pic = `<div class="frame">${p.src ? `<img class="photo" src="${p.src}" alt="">` : photo(p.pic, version === 'b' ? 1 : 0.58)}</div>`
  const head = `${kind(p.type)}<h2 class="hero-t">${esc(p.head)}</h2>`
  const rest = `<p class="lead">${esc(p.line)}</p>${p.facts ? facts(p.facts) : ''}${button}`
  return version === 'b'
    ? `<section class="big-story b" ${attrs}>${pic}<div class="words"><div>${head}</div><div class="side">${rest}</div></div></section>`
    : `<section class="big-story a" ${attrs}><div class="words">${head}${rest}</div>${pic}</section>`
}

function tile(post, width = '', attrs = '') {
  const p = post
  if (p.type === 'must') {
    return `<article class="tile must ${width}" ${attrs}>${kind('must')}<h2>${esc(p.head)}</h2><p>${esc(p.line)}</p>
      <div class="foot">${
        S.got
          ? `<button class="btn pressed" disabled style="opacity:1">${icon('check')} Got it</button>`
          : `<button class="btn line" data-do="got">Got it</button>`
      }<button class="link" data-do="open" data-to="must">Read it all</button></div></article>`
  }
  if (p.type === 'event') {
    return `<article class="tile event ${width}" ${attrs}>
      <p class="day"><strong>${esc(p.day)}</strong><span>${esc(p.week)}<br>${esc(p.month)}</span></p>
      <h2>${esc(p.head)}</h2><ul class="meta"><li>${icon('clock')} ${esc(p.time)}</li><li>${icon('map-pin')} ${esc(p.place)}</li></ul>
      ${p.button ? `<div class="foot"><button class="btn line" data-do="open" data-to="event">${esc(p.button)}</button></div>` : ''}</article>`
  }
  if (p.type === 'welcome') {
    return `<article class="tile welcome ${width}" ${attrs}><div class="cover face">${lines('0 0 600 245')}${p.face ? face() : `<b class="letters" aria-hidden="true">${esc((p.name || '?').slice(0, 2))}</b>`}</div>
      <div class="txt"><h2>${esc(p.head)}</h2><p class="small muted">${esc(p.line)}</p>
      ${p.button ? `<div class="foot"><button class="btn line" data-do="hello">${esc(p.button)}</button></div>` : ''}</div></article>`
  }
  if (p.type === 'win') {
    return `<article class="tile welcome ${width}" ${attrs}><div class="frame" style="height:200px;border-radius:0">${p.src ? `<img class="photo" src="${p.src}" alt="">` : photo(p.pic ?? 'finished', 0.5)}</div>
      <div class="txt">${kind('win')}<h2>${esc(p.head)}</h2><p class="small muted">${esc(p.line)}</p>
      <div class="foot"><button class="btn line" data-do="go" data-to="project">${esc(p.button || 'See the project')}</button></div></div></article>`
  }
  return `<article class="tile bignews cover ${width}" ${attrs}>${lines(null, 11, '300 64 600 250')}${kind('big')}<h2>${esc(p.head)}</h2><p>${esc(p.line)}</p>
    ${p.button ? `<div><button class="btn on-navy" data-do="open" data-to="big">${esc(p.button)}</button></div>` : ''}</article>`
}

function taskTile(width, attrs) {
  const n = S.done ? 8 : 7
  return `<article class="tile ${width}" ${attrs}><p class="kind">${icon('circle-check')} To do by Fri 29 Jan</p>
    <h2>Book your fire training</h2><p class="small muted">Pick one of the four mornings. It takes an hour.</p>
    <div style="margin-top:auto;display:grid;gap:8px"><div class="bar" role="img" aria-label="${n} of 12 done"><i style="transform:scaleX(${n / 12})"></i></div>
    <p class="cap">${n} of 12 done. You see this because you wrote it.</p></div>
    <div class="foot" style="margin-top:0">${
      S.done
        ? `<button class="btn pressed" disabled style="opacity:1">${icon('check')} Done</button><button class="link" data-do="undone">Undo</button>`
        : `<button class="btn line" data-do="done">Done</button>`
    }</div></article>`
}

/* ---- Stories for you ------------------------------------------------------------------------------ */
/** A cover for a story with no photo that we may use: its topic, on the contour lines. */
const TOPICS = {
  leader: ['New leader', 'navy', '0 40 600 330'],
  hiring: ['Hiring', 'stone', '30 540 560 308'],
}
const topicCover = (topic) => {
  const [words, ground, view] = TOPICS[topic]
  return `<div class="cover topic ${ground}">${lines(view)}<p>${words}</p></div>`
}
const STORIES = {
  northwind: {
    company: 'Northwind',
    head: 'Northwind signed a lease in Perth',
    line: 'The company takes six floors in the city centre from July, for about 400 people.',
    why: 'You met them on 9 Dec.',
    whyIcon: 'handshake',
    pic: 'city',
    sites: [
      ['Sample Property Wire', 'Tue 19 Jan'],
      ['Sample Business Daily', 'Tue 19 Jan'],
      ["Northwind's own website", 'Mon 18 Jan'],
    ],
  },
  health: {
    company: 'Sample Health',
    head: 'Sample Health has a new chief executive',
    line: 'The new leader starts in March and plans one head office for three teams.',
    why: 'You own this company in HubSpot.',
    whyIcon: 'building-2',
    topic: 'leader',
    sites: [['Sample Business Daily', 'Tue 19 Jan']],
  },
  logistics: {
    company: 'Sample Logistics',
    head: 'Sample Logistics is hiring 80 people',
    line: 'The new jobs are in Adelaide, for a second warehouse office.',
    why: 'Sam, in your team, owns this company.',
    whyIcon: 'users',
    topic: 'hiring',
    sites: [["Sample Logistics' own website", 'Mon 18 Jan']],
    other: 'Sam',
  },
  repair: {
    head: 'More Sydney offices repair their furniture',
    line: 'A survey of 60 companies says that repair now costs them about half of buying new.',
    why: 'A topic for your department.',
    whyIcon: 'newspaper',
    pic: 'desks',
    sites: [['Sample Design Weekly', 'Mon 18 Jan']],
  },
}
function takeButton(id, main = false) {
  const s = STORIES[id]
  if (s.other) return `<p class="onit">${icon('circle-check')} ${s.other} is on it</p>`
  if (S.taken[id]) return `<p class="onit">${icon('circle-check')} You're on it</p><button class="link" data-do="handback" data-id="${id}">Hand it back</button>`
  return `<button class="btn ${main ? 'main-act big' : 'line'}" data-do="take" data-id="${id}">I'll take this one</button>`
}
const site = ([name]) =>
  `<button class="link" data-do="read" data-site="${esc(name)}">${esc(name)} ${icon('external-link')}</button>`
function story(id, first, attrs) {
  const s = STORIES[id]
  const pic = s.pic ? `<div class="frame">${photo(s.pic, first ? 0.5 : 0.33)}</div>` : topicCover(s.topic)
  const more = s.sites.length - 1
  const acts = s.company
    ? `${takeButton(id)}<button class="btn quiet" data-do="go" data-to="story" data-id="${id}">More</button>`
    : `<button class="btn line" data-do="read" data-site="${esc(s.sites[0][0])}">Read it ${icon('external-link')}</button>`
  const txt = `<p class="why">${icon(s.whyIcon)} ${esc(s.why)}</p>
    <h3>${s.company ? `<button data-do="go" data-to="story" data-id="${id}">${esc(s.head)}</button>` : esc(s.head)}</h3><p>${esc(s.line)}</p>
    <p class="from">${site(s.sites[0])}<span class="cap">${more ? `and ${more} more, ` : ''}${s.sites[0][1]}</span></p>
    <div class="row-acts">${acts}</div>`
  return first
    ? `<article class="story first" ${attrs}>${pic}<div class="txt">${txt}</div></article>`
    : `<article class="story" ${attrs}>${pic}${txt}</article>`
}

const OLDER = [
  ['12 Jan', 'Our new timber supplier, and what changes'],
  ['6 Jan', 'Welcome back: the year in four dates'],
  ['18 Dec', 'The office is closed from 24 Dec to 4 Jan'],
]
function end() {
  return `<footer class="end"><svg class="rings" viewBox="0 0 120 64" aria-hidden="true" fill="none" stroke="currentColor">
      <path d="M8 40c6-22 34-34 60-30s46 16 44 30-26 20-54 20S4 56 8 40z" opacity=".35"/><path d="M24 40c4-16 24-24 42-21s32 11 30 21-18 13-37 13-38-3-35-13z" opacity=".55"/><path d="M42 39c3-9 14-13 24-11s17 6 16 11-10 7-20 7-22-2-20-7z" opacity=".8"/></svg>
    <p>You're all caught up.</p><button class="link" data-do="older" aria-expanded="${S.older}">${S.older ? 'Hide older announcements' : 'Older announcements'}</button>
    ${S.older ? `<ul class="older">${OLDER.map(([d, t]) => `<li><time>${d}</time>${t}</li>`).join('')}</ul>` : ''}</footer>`
}

/* ---- The screens ----------------------------------------------------------------------------------- */
const head = () => `<div class="news-head"><h1>News</h1><p class="small muted">Wednesday 20 January</p>
  <div class="right"><button class="btn line" data-do="go" data-to="write" aria-label="Write an announcement">${icon('file-pen-line')} <span>Write an announcement</span></button></div></div>`

const PAGES = {
  front() {
    const fade = (n) => `data-fade="${n}"`
    const mine = S.posted
    const hero = mine?.big ? mine : POSTS.win
    const first = mine && !mine.big ? tile(mine, 'w12', fade(1)) : ''
    const winTile = mine?.big ? tile(POSTS.win, 'w12', fade(5)) : ''
    return frame(
      ['News'],
      `<div class="news">${head()}${bigStory(hero, S.hero, fade(0))}
        <section class="tiles" aria-label="Announcements">${first}${tile(POSTS.must, 'w4', fade(1))}${tile(POSTS.event, 'w4', fade(2))}${tile(POSTS.welcome, 'w4', fade(3))}
          ${tile(POSTS.big, 'w7', fade(4))}${taskTile('w5', fade(5))}${winTile}</section>
        <section class="sec" aria-labelledby="foryou"><header ${fade(6)}><h2 id="foryou">For you</h2><p class="small muted">3 stories about your clients, and 1 more</p>${aiMark('Written by AI, and checked against each source at 6:52 am')}</header>
          <div class="stories">${story('northwind', true, fade(7))}${story('health', false, fade(7))}${story('logistics', false, fade(7))}${story('repair', false, fade(7))}</div></section>
        ${end()}</div>`,
    )
  },

  quiet() {
    return frame(
      ['News'],
      `<div class="news">${head()}${bigStory(
        {
          type: 'big',
          head: 'Summer hours start on Monday',
          line: 'The office opens at 8 am and closes at 4 pm until the end of February.',
          button: 'Read it',
          to: null,
          by: 'From Priya, this morning',
        },
        'a',
        'data-fade="0"',
      )}${end()}</div>`,
    )
  },

  designs() {
    const t = S.design
    const p = POSTS[t]
    const say = {
      big: 'The Navy cover, or your photo. For news that everyone should hear.',
      win: 'A finished project or a won job: the photo and three facts.',
      welcome: 'A face, a name and a role. One button to say hello.',
      event: 'The day is the picture, so you see it from across the room.',
      must: 'Plain on purpose: no photo, no big words, one button. Only its author and the admins see who has read it.',
    }[t]
    const wide = t === 'win' ? bigStory(p, S.hero) : t === 'big' ? bigStory({ ...p, by: 'From Sam, Monday' }, 'a') : ''
    return frame(
      ['News', 'The five designs'],
      `<div class="page"><button class="back" data-do="go" data-to="front">${icon('arrow-left')} News</button>
        <h1 style="margin:12px 0 4px;font-size:24px">The five designs</h1><p class="muted" style="margin-bottom:20px">You pick the type. The design does the rest.</p>
        <div class="tabs" role="tablist" aria-label="The type">${Object.entries(KINDS)
          .map(
            ([id, [name, pic]]) =>
              `<button role="tab" aria-selected="${id === t}" data-do="design" data-id="${id}">${icon(pic)} ${name}</button>`,
          )
          .join('')}</div>
        <p style="margin-top:20px;max-width:65ch">${say}</p>
        <div class="show swap">${wide ? `<div><p class="cap">As the big story</p>${wide}</div>` : ''}
          <div><p class="cap">On the front page</p><div class="tiles">${tile(p, { big: 'w7', win: 'w5', welcome: 'w4', event: 'w4', must: 'w5' }[t])}</div></div>
          <div><p class="cap">Opened</p>${opened(t)}</div></div></div>`,
    )
  },

  post() {
    return frame(
      ['News', POSTS[S.design].head],
      `<div class="page"><button class="back" data-do="go" data-to="front">${icon('arrow-left')} News</button>${opened(S.design, true)}</div>`,
    )
  },

  project() {
    return frame(
      ['News', 'Sample Labs'],
      `<div class="page"><button class="back" data-do="go" data-to="front">${icon('arrow-left')} News</button>
        <header class="p-head" data-fade="0"><div>${kind('win')}<h1 class="hero-t">Sample Labs has a new home</h1></div>
          <div class="side"><p class="muted" style="font-size:18px">Three old floors became one bright one, and nobody lost a day of work.</p>${facts(POSTS.win.facts)}</div></header>
        <figure data-fade="1"><div class="ba" style="--at:50%">${photo('finished', 1)}<div class="b" style="position:absolute;inset:0">${photo('before', 1)}</div>
            <i class="handle"><span>${icon('chevron-left')}${icon('chevron-right')}</span></i>
            <input type="range" min="0" max="100" value="50" data-slide aria-label="Before and after" aria-valuetext="Half before, half after"></div>
          <figcaption class="ba-words"><span>Before<small>August 2026</small></span><span>After<small>January 2027</small></span></figcaption></figure>
        <div class="two" data-fade="2"><div><h2>The story</h2><div class="read"><p>Sample Labs had three floors and one problem: nobody met. The teams sat behind partitions, and the only shared room was the corridor.</p>
            <p>We put the long table in the middle, next to the kitchen. The desks moved to the windows, and the quiet rooms to the back. The old carpet went to another company, and most of the furniture was repaired, not replaced.</p>
            <p>The move took one weekend. On Monday the lights were on and the coffee was hot.</p></div></div>
          <div><h2>Who worked on it</h2>${peopleList([
            ['Priya', 'Design'],
            ['Sam', 'Project manager'],
            ['Jo', 'Workplace strategy'],
          ])}</div></div>
        <section class="gallery" aria-label="More photos" data-fade="3">${[
          ['table', 'The long table, next to the kitchen'],
          ['desks', 'Desks by the windows'],
          ['lounge', 'The corner where people meet'],
        ]
          .map(([p, c]) => `<figure><div class="frame">${photo(p, 0.34)}</div><figcaption class="small">${c}</figcaption></figure>`)
          .join('')}</section>
        <p class="cap" style="margin-top:16px">Pictures: drawn for this mockup. Shown with Sample Labs' yes.</p></div>`,
    )
  },

  story() {
    const id = S.storyId ?? 'northwind'
    const s = STORIES[id]
    const name = s.company
    const mine = S.taken[id]
    return frame(
      ['News', name],
      `<div class="page"><button class="back" data-do="go" data-to="front">${icon('arrow-left')} News</button>
        <div class="story-page"><div data-fade="0">${s.pic ? `<div class="frame">${photo(s.pic, 0.58)}</div>` : topicCover(s.topic)}
            <h1>${esc(s.head)}</h1><p style="font-size:18px;max-width:52ch">${esc(s.line)}</p>
            <p class="why" style="margin:16px 0 24px">${icon(s.whyIcon)} ${esc(s.why)}</p>
            <h2 style="font-size:14px;margin-bottom:8px">Read it at the source</h2>
            <ul class="sources">${s.sites
              .map(
                ([name, day]) =>
                  `<li><a href="#" data-do="read" data-site="${esc(name)}">${esc(name)} ${icon('external-link')}<span>${day}</span></a></li>`,
              )
              .join('')}</ul>
            <div style="margin-top:12px">${aiMark('Written by AI in our own words, and checked against each source at 6:52 am')}</div></div>
          <div class="acts" data-fade="1">
            <section class="act"><h2>${s.other ? `${s.other} is on it` : mine ? "You're on it" : 'Who picks this up?'}</h2>
              <p class="small muted">${s.other ? `${s.other} took this story yesterday.` : mine ? 'The others see "Jo is on it". The owner gets one line on Today.' : 'One press, and the others see that you have it.'}</p>
              ${
                s.other
                  ? ''
                  : mine
                    ? `<div class="row-acts">${S.task ? `<p class="onit">${icon('circle-check')} Task saved: Call Jo at ${name}, Fri 22 Jan</p>` : `<button class="btn line" data-do="task">Make a HubSpot task</button>`}<button class="link" data-do="handback" data-id="${id}">Hand it back</button></div>`
                    : takeButton(id, true)
              }</section>
            <section class="act"><h2>Dig deeper</h2>${digDeeper(name)}</section>
            <section class="act"><h2>Do you know someone?</h2>${ask(name)}</section>
          </div></div></div>`,
    )
  },

  write() {
    return frame(['News', 'Write an announcement'], writePage())
  },

  tv() {
    return tvPage()
  },
}

function opened(type, top = false) {
  const p = POSTS[type]
  const tag = top ? 'h1' : 'h3'
  if (type === 'big')
    return `<div class="cover a-head">${lines()}${kind('big')}<${tag} class="hero-t">${p.head}</${tag}><p class="lead">${p.line}</p></div>
      <div class="two" style="margin-top:32px"><div class="read"><p>We have worked in Perth for six years from a borrowed room. From 1 March we have a door of our own, with space for twelve people and a model workshop.</p><p>If you would like to spend a week there this year, tell Sam by the end of February.</p></div>
      <div><h2>From</h2>${peopleList([['Sam', 'Posted Mon 18 Jan']])}</div></div>`
  if (type === 'welcome')
    return `<div class="two" style="margin-top:16px;align-items:center"><div><${tag} class="hero-t" style="margin:0 0 16px">${p.head}</${tag}><p style="font-size:18px" class="muted">${p.line}</p>
      <div class="read" style="margin-top:20px"><p>Priya joins the design team after eight years of hospitals and laboratories. Ask about ceramics, and about the best dumplings near the office.</p></div>
      <div style="margin-top:20px"><button class="btn main-act big" data-do="hello">Say hello</button></div></div>
      <div class="cover frame" style="height:320px;background:var(--watch-soft);color:var(--foreground)">${lines('0 0 600 450')}${face('100%').replace('style="', 'style="position:absolute;inset:0;margin:auto;')}</div></div>`
  if (type === 'event')
    return `<div class="two" style="margin-top:16px"><div class="cover a-head stone" style="margin:0">${lines(null, 10, '300 40 600 330')}<div class="event"><p class="day"><strong style="font-size:8rem">${p.day}</strong><span style="font-size:24px">${p.week}<br>${p.month}</span></p></div><${tag} class="hero-t">${p.head}</${tag}></div>
      <div><ul class="meta" style="font-size:16px;gap:10px"><li>${icon('clock')} ${p.time} to 2 pm</li><li>${icon('map-pin')} ${p.place}</li><li>${icon('users')} Everyone</li></ul>
      <div class="read" style="margin-top:20px"><p>Priya is cooking. There is a meat dish, a fish dish and two without either. Tell Sam if you can't eat something.</p></div>
      <div style="margin-top:20px"><button class="btn main-act big" data-do="link" data-words="the menu">See the menu</button></div></div></div>`
  if (type === 'must')
    return `<div style="max-width:680px;margin-top:16px">${kind('must')}<${tag} style="margin:12px 0 16px;font-size:24px;line-height:1.25">${p.head}</${tag}>
      <div class="read"><p>${p.line}</p><p>The site manager writes your name on the board at the gate. When you leave, they take it off. So in an emergency, we know who is inside.</p><p>This counts for visitors and clients too. Tell them before they come.</p></div>
      <div class="row-acts" style="margin-top:24px">${S.got ? `<button class="btn pressed" disabled style="opacity:1">${icon('check')} Got it</button>` : `<button class="btn main-act" data-do="got">Got it</button>`}<p class="cap">From Sam, Tue 19 Jan. Updated 20 Jan.</p></div>
      <div style="margin-top:32px;padding-top:20px;border-top:1px solid var(--border)"><h2 style="font-size:16px">Who has read it</h2><p class="cap" style="margin-bottom:12px">Only you, as its author, and the admins see this.</p>
        <dl class="readers"><div><dt>Not yet</dt><dd>${S.got ? 'Sam, Priya' : 'Jo (you), Sam, Priya'}</dd></div><div><dt>Read it</dt><dd>${S.got ? 'Jo (you) and 12 others' : '12 people'}</dd></div></dl><button class="btn line" data-do="remind">${icon('bell')} Remind the others</button></div></div>`
  return `<div style="margin-top:16px">${bigStory(POSTS.win, S.hero)}</div>`
}

function digDeeper(name) {
  if (S.research === 'running')
    return `<div class="work" aria-live="polite"><p class="doing">${icon('cpu')} Researching ${name}</p><div class="bar"><i data-work style="transform:scaleX(.1)"></i></div><p class="cap">Usually about 4 minutes. You can leave this page. We'll tell you when it's done.</p></div>`
  if (S.research === 'ready')
    return `<p class="onit">${icon('circle-check')} The report is ready</p><button class="btn line" data-do="report">Open the report</button>`
  return `<p class="small muted">A full research report on ${name}: who leads it, where it's going, and who to call.</p><button class="btn line" data-do="dig">Dig deeper</button>`
}

function ask(name) {
  const flip = `<div class="tabs" role="group" aria-label="Who is looking" style="margin-top:8px"><button aria-pressed="${S.asker}" data-do="asker" data-v="1">You asked</button><button aria-pressed="${!S.asker}" data-do="asker" data-v="">As a colleague sees it</button></div>`
  if (!S.asked)
    return `<p class="small muted">Ask the team. Everyone at Contour will see this company's name.</p><button class="btn line" data-do="ask">Ask the team</button>`
  if (S.asker)
    return `<p class="small">You asked everyone today. Only you and the company's owner see the answers.</p>
      <div style="width:100%">${S.know !== null ? `<div class="answer"><span class="initials">Yo</span><div><b>A colleague</b><br>${esc(S.know || 'I know someone there.')}</div></div>` : ''}<div class="answer"><span class="initials">Pr</span><div><b>Priya</b><br>I worked with their head of property in my last job.</div></div></div>${flip}`
  return `<p style="font-size:18px;font-weight:600;line-height:1.35">Does anyone know someone at ${name}?</p>
    ${
      S.know !== null
        ? `<p class="onit">${icon('circle-check')} Thanks. Jo sees your answer.</p>`
        : `<label class="field" style="width:100%"><span>Who, and how? <em>(optional)</em></span><input id="know" placeholder="Their office manager, from a course"></label><button class="btn line" data-do="know">I know someone</button>`
    }${flip}`
}

/* ---- Write an announcement ------------------------------------------------------------------------- */
const W = {
  type: 'big',
  head: 'A second floor for the workshop',
  line: 'From Monday there is twice the room for models and samples.',
  text: '',
  button: 'See the plan',
  name: 'Sam',
  role: 'Project manager, Sydney',
  day: '2027-02-12',
  time: '5:30 pm',
  place: 'The roof terrace, Sydney',
  size: '640 m²',
  weeks: '9 weeks',
  city: 'Sydney',
  pic: null,
  alt: '',
  credit: '',
  may: false,
  who: 'Everyone',
  big: true,
  tv: true,
  from: 'now',
}
const SAMPLE = {
  big: ['A second floor for the workshop', 'From Monday there is twice the room for models and samples.', 'See the plan'],
  win: ['Sample Logistics said yes', 'A new head office for 60 people. We start on site in March.', 'See the project'],
  welcome: ['Welcome, Sam', 'Project manager, Sydney. Starts on Monday.', 'Say hello'],
  event: ['Drinks on the roof', '', "Say you're coming"],
  must: ['Change your password this week', 'It takes two minutes. Use four words that only you would put together.', ''],
}
const SPOKEN = {
  head: { big: 'Our workshop doubles in size', win: 'Sample Logistics picked us', welcome: 'Welcome, Sam', event: 'Drinks on the roof', must: 'Change your password by Friday' },
  line: 'Come and have a look on Monday at nine. There will be cake.',
}
function draft() {
  const day = new Date(`${W.day}T00:00:00`)
  const good = !Number.isNaN(day.getTime())
  return {
    type: W.type,
    head: W.type === 'welcome' ? `Welcome, ${W.name || 'their name'}` : W.head || 'Your headline',
    line: W.type === 'welcome' ? W.role || 'Their role and city' : W.line || (W.type === 'event' ? '' : 'One line that says what it means for people.'),
    button: W.button,
    name: W.name,
    face: W.pic === 'portrait',
    day: good ? String(day.getDate()) : '?',
    month: good ? MONTHS[day.getMonth()] : '',
    week: good ? DAYS[day.getDay()] : 'Pick a day',
    time: W.time || 'The time',
    place: W.place || 'The place',
    facts: W.type === 'win' ? [[W.size || '?', 'Size'], [W.weeks || '?', 'On site'], [W.city || '?', 'City']] : null,
    pic: W.pic,
    by: 'From you, now',
    big: W.big && ['big', 'win'].includes(W.type),
  }
}
function preview() {
  const d = draft()
  return d.big ? bigStory(d, S.hero) : `<div class="tiles">${tile(d, { big: 'w12', win: 'w7', welcome: 'w5', event: 'w5', must: 'w7' }[d.type])}</div>`
}
function input(id, label, max = 0, area = false) {
  const left = max ? `<em>(${max} letters at most)</em>` : ''
  const box = area
    ? `<textarea id="w-${id}" data-w="${id}">${esc(W[id])}</textarea>`
    : `<input id="w-${id}" data-w="${id}" value="${esc(W[id])}" ${max ? `maxlength="${max}"` : ''}>`
  const mic = ['head', 'line', 'text'].includes(id)
  return `<label class="field" for="w-${id}"><span>${label} ${left}</span>${mic ? `<span class="with-mic">${box}<button type="button" data-do="mic" data-id="${id}" aria-pressed="false" aria-label="Say the ${label.toLowerCase()}">${icon('mic')}</button></span>` : box}</label>`
}
function writePage() {
  const t = W.type
  const thumb = W.pic === 'portrait' ? `<span class="thumb">${face('48px')}</span>` : `<img src="photos/${W.pic}-640.jpg" alt="">`
  const photoRow = `<div class="field"><span>Photo <em>${{ win: '(the finished place)', welcome: '(a face)' }[t] ?? '(optional)'}</em></span><button type="button" class="drop" data-do="pick">${
    W.pic
      ? `${thumb}<span>${W.pic}.jpg<small>${t === 'welcome' ? 'Press to take it out.' : 'Press for another one.'}</small></span>`
      : `${icon('image', 'xl')}<span>Add a photo<small>Your browser first takes out where it was taken.</small></span>`
  }</button></div>${
    W.pic
      ? `<div class="pair">${input('alt', "What's in it?")}${input('credit', 'Who took it?')}</div>
         <label class="tick"><input type="checkbox" id="w-may" ${W.may ? 'checked' : ''}><span>We may use this photo, and everyone in it is happy to be shown.</span></label>`
      : ''
  }`
  const own = {
    big: input('head', 'Headline', 80) + input('line', 'One line', 160) + input('text', 'The rest', 0, true) + photoRow,
    win:
      input('head', 'Headline', 80) +
      input('line', 'One line', 160) +
      `<div class="pair three">${input('size', 'Size')}${input('weeks', 'Weeks')}${input('city', 'City')}</div>` +
      photoRow,
    welcome: `<div class="pair">${input('name', 'Name')}${input('role', 'Role and city')}</div>` + input('text', 'Something to talk about', 0, true) + photoRow,
    event:
      input('head', 'What is it?', 80) +
      `<div class="pair"><label class="field" for="w-day"><span>Day</span><input id="w-day" type="date" data-w="day" value="${esc(W.day)}"></label>${input('time', 'Time')}</div>` +
      input('place', 'Place') +
      input('text', 'The rest', 0, true),
    must: input('head', 'Headline', 80) + input('line', 'What people must know', 160) + input('text', 'The rest', 0, true),
  }[t]
  const canBig = ['big', 'win'].includes(t)
  return `<div class="page" style="max-width:1248px"><button class="back" data-do="go" data-to="front">${icon('arrow-left')} News</button>
    <div style="display:flex;flex-wrap:wrap;gap:8px 16px;align-items:center;margin-top:12px"><h1 style="font-size:24px">Write an announcement</h1><p class="cap" data-saved>Draft saved</p></div>
    <div class="tabs formtabs" role="group" aria-label="Write, or see it" style="margin-top:16px"><button aria-pressed="${S.tab === 'write'}" data-do="tab" data-id="write">Write</button><button aria-pressed="${S.tab === 'see'}" data-do="tab" data-id="see">See it</button></div>
    <div class="write" data-tab="${S.tab}"><form onsubmit="return false">
      <fieldset style="border:0;margin:0;padding:0;min-width:0"><legend class="sr">What kind is it?</legend><div class="types">${Object.entries(KINDS)
        .map(
          ([id, [name, pic]]) =>
            `<label><input type="radio" name="type" value="${id}" ${id === t ? 'checked' : ''}>${icon(pic, 'l')}${name}</label>`,
        )
        .join('')}</div></fieldset>
      ${own}${t === 'must' ? '' : input('button', 'Words on the button')}
      <div class="pair"><label class="field" for="w-who"><span>Who it's for</span><select id="w-who" data-w="who">${['Everyone', 'Design', 'Delivery', 'Business development']
        .map((o) => `<option ${o === W.who ? 'selected' : ''}>${o}</option>`)
        .join('')}</select></label>
      <label class="field" for="w-from"><span>Shows from</span><select id="w-from" data-w="from"><option value="now">Now</option><option value="mon" ${W.from === 'mon' ? 'selected' : ''}>Mon 25 Jan, 8 am</option></select></label></div>
      ${canBig ? sw('big', 'Show it big', 'At the top of News for 7 days.') : ''}
      ${W.who === 'Everyone' ? sw('tv', 'Show on the office screen', 'On the TV, for everyone who walks by.') : `<p class="cap">Only ${esc(W.who)} will see it, so it stays off the office screen.</p>`}
      <div class="send-row"><button class="btn main-act" data-do="showit">${W.from === 'now' ? 'Show it now' : 'Show it on Monday'}</button><button class="btn quiet" type="button" data-do="later">Keep as a draft</button></div>
    </form>
    <div class="see"><p class="cap">This is how it looks${draft().big ? ', at the top of News' : ' on News'}</p><div class="paper" data-preview><div class="fit">${preview()}</div></div></div></div></div>`
}
const sw = (id, label, help) =>
  `<div class="sw"><button type="button" role="switch" aria-checked="${W[id]}" aria-label="${label}" data-do="switch" data-id="${id}"></button><span>${label}<small>${help}</small></span></div>`

/* ---- The office screen: 12 seconds each, with Pause -------------------------------------------------- */
const SLIDE_MS = 12000
const TV = { at: 0, ms: 0, playing: true, timer: 0, last: 0 }
const SLIDES = [
  () => `<div class="slide split"><div class="txt">${kind('win')}<h1>Sample Labs has a new home</h1><p class="lead">Three old floors became one bright one.</p>${facts(POSTS.win.facts)}</div>${photo('finished', 1)}</div>`,
  () => `<div class="slide split"><div class="cover stone center">${lines('0 0 600 760')}<p class="day" style="text-align:left"><span>Friday<br>Jan</span><strong>22</strong></p></div><div class="txt"><h1>Team lunch</h1><p class="lead">12:30 pm, our kitchen in Melbourne. Priya is cooking.</p></div></div>`,
  () => `<div class="slide cover full">${lines()}${kind('big')}<h1>We're opening in Perth</h1><p class="lead">Our new studio opens its doors on 1 March.</p></div>`,
  () => `<div class="slide split"><div class="txt"><h1>Welcome, Priya</h1><p class="lead">Senior designer, Melbourne. Starts on Monday.</p></div><div class="cover center" style="align-content:end;background:var(--watch-soft);color:var(--foreground)">${lines('0 0 600 560')}${face('80cqh')}</div></div>`,
  () => `<div class="slide split"><div class="txt"><p class="kind">${icon('newspaper')} In the news</p><h1 style="font-size:4.4cqw">More offices in Sydney are being repaired, not replaced</h1><p class="lead">Sample Business Daily, 19 Jan</p></div>${photo('desks', 1)}</div>`,
]
function tvPage() {
  return `<div class="tv-page"><div style="width:100%;display:grid;justify-items:center"><div class="tv" role="region" aria-label="The office screen">
      <div data-slide>${SLIDES[TV.at]()}</div>
      <footer><b>Contour HQ</b><span class="muted">Wed 20 Jan, 8:42 am</span><span class="track" aria-hidden="true">${SLIDES.map((_, i) => `<i data-t="${i}"></i>`).join('')}</span>
        <button data-do="tv-play">${TV.playing ? `${icon('pause')} Pause` : `${icon('play')} Play`}</button><button data-do="tv-next">Next ${icon('chevron-right')}</button></footer></div>
      <p class="tv-note">A page of its own for a TV. It holds only announcements marked for the screen, and public stories. No client story can reach it.</p></div></div>`
}
function tvDraw() {
  const tv = stage.querySelector('.tv')
  if (!tv) return
  tv.querySelectorAll('[data-t]').forEach((t, i) => {
    t.style.setProperty('--done', i < TV.at ? 1 : i === TV.at ? TV.ms / SLIDE_MS : 0)
  })
}
function tvShow(at) {
  TV.at = (at + SLIDES.length) % SLIDES.length
  TV.ms = 0
  const box = stage.querySelector('[data-slide]')
  if (box) box.innerHTML = SLIDES[TV.at]()
  box?.firstElementChild?.classList.add('swap')
  tvDraw()
}
function tvTick(now) {
  if (S.screen !== 'tv') return
  if (TV.playing && TV.last) TV.ms += now - TV.last
  TV.last = now
  if (TV.ms >= SLIDE_MS) tvShow(TV.at + 1)
  tvDraw()
  requestAnimationFrame(tvTick)
}

/* ---- Messages and pop-ups ------------------------------------------------------------------------------ */
function toast(words, undo) {
  const box = stage.querySelector('.toasts')
  const el = document.createElement('div')
  el.className = 'toast'
  el.innerHTML = `${icon('circle-check')}<span>${words}</span>${undo ? '<button class="link">Undo</button>' : ''}`
  if (undo)
    el.querySelector('button').onclick = () => {
      undo()
      el.remove()
      draw()
    }
  box.replaceChildren(el)
  setTimeout(() => el.remove(), 6000)
}
let backTo = null
function pop(title, body, buttons) {
  backTo = document.activeElement
  stage.querySelector('.toasts').replaceChildren()
  const el = document.createElement('div')
  el.className = 'overlay'
  el.innerHTML = `<div class="pop" role="dialog" aria-modal="true" aria-labelledby="pop-t"><h2 id="pop-t">${title}</h2><div class="small" style="display:grid;gap:12px">${body}</div><div class="row-acts">${buttons}</div></div>`
  stage.append(el)
  ;(el.querySelector('input') ?? el.querySelector('.main-act') ?? el.querySelector('button')).focus()
  el.addEventListener('pointerdown', (e) => {
    if (e.target === el) closePop()
  })
}
function closePop() {
  const el = stage.querySelector('.overlay')
  if (!el) return false
  el.remove()
  if (backTo?.isConnected) backTo.focus()
  return true
}
const cancel = `<button class="btn quiet" data-do="close">Cancel</button>`

/* ---- What each button does -------------------------------------------------------------------------------- */
const DO = {
  go(el) {
    if (el.dataset.id) S.storyId = el.dataset.id
    go(el.dataset.to)
  },
  open(el) {
    S.design = el.dataset.to
    if (S.screen === 'quiet' || !POSTS[S.design]) S.design = 'big'
    go('post')
  },
  menu(el) {
    closePop()
    toast(`In the app, this opens ${el.dataset.name}.`)
  },
  fold() {
    stage.querySelector('.app').style.gridTemplateColumns = S.menuOpen ? '' : '0 minmax(0, 1fr)'
    stage.querySelector('.menu').style.visibility = S.menuOpen ? '' : 'hidden'
    S.menuOpen = !S.menuOpen
  },
  sheet() {
    pop(
      'Menu',
      `<div style="display:grid;grid-template-columns:1fr 1fr;gap:4px">${MENU.map(
        ([pic, name]) =>
          `<button class="btn quiet" style="justify-content:flex-start;${name === 'News' ? 'background:var(--accent-soft);color:var(--accent-ink)' : 'font-weight:400'}" data-do="${name === 'News' ? 'sheet-news' : 'menu'}" data-name="${name}">${icon(pic, 'l')} ${name}</button>`,
      ).join('')}</div>`,
      '',
    )
  },
  'sheet-news'() {
    closePop()
    go('front')
  },
  got() {
    S.got = true
    draw()
    toast('Got it. It leaves Today too.')
  },
  done() {
    S.done = true
    draw()
  },
  undone() {
    S.done = false
    draw()
  },
  hello() {
    toast('In the app, this opens the link that its author gave it, like a message to Priya.')
  },
  link(el) {
    toast(`In the app, this opens the link that its author gave it: ${esc(el.dataset.words)}.`)
  },
  remind() {
    toast('Reminder sent. It moves up on their Today, and says "Reminder from Jo".')
  },
  older() {
    S.older = !S.older
    draw()
  },
  read(el) {
    toast(`In the app, this opens the story at ${esc(el.dataset.site)}, in a new tab.`)
  },
  take(el) {
    const id = el.dataset.id
    S.taken[id] = 'me'
    draw()
    toast('The others now see "Jo is on it".', () => delete S.taken[id])
  },
  handback(el) {
    delete S.taken[el.dataset.id]
    S.task = false
    draw()
    toast('Handed back. Anyone can take it now.')
  },
  task() {
    pop(
      'Check the task before it goes to HubSpot',
      `<label class="field"><span>Task</span><input value="Call Jo at Northwind about the Perth lease"></label><div class="pair"><label class="field"><span>Due</span><input type="date" value="2027-01-22"></label><label class="field"><span>For</span><select><option>Me</option><option>Sam</option></select></label></div>`,
      `${cancel}<button class="btn main-act" data-do="task-save">Send to HubSpot</button>`,
    )
  },
  'task-save'() {
    closePop()
    S.task = true
    draw()
    toast('Task sent to HubSpot.')
  },
  dig() {
    pop(
      'Start a research report?',
      '<p>It reads the web for about 4 minutes and costs about US$0.40. You can leave the page meanwhile.</p>',
      `${cancel}<button class="btn main-act" data-do="dig-go">Start the report</button>`,
    )
  },
  'dig-go'() {
    closePop()
    S.research = 'running'
    draw()
    const begin = performance.now()
    const step = () => {
      const part = Math.min(1, (performance.now() - begin) / 6000)
      const bar = stage.querySelector('[data-work]')
      if (bar) bar.style.transform = `scaleX(${0.1 + part * 0.9})`
      if (part < 1) return setTimeout(step, 300)
      S.research = 'ready'
      draw()
      toast('Research report ready: Northwind')
    }
    setTimeout(step, 300)
  },
  running() {
    toast('Researching Northwind. Started just now, by you.')
  },
  report() {
    toast('In the app, this opens the report in Research.')
  },
  ask() {
    pop(
      'Ask the team about Northwind?',
      "<p>Everyone at Contour will see this company's name. Only you and the company's owner see the answers.</p>",
      `${cancel}<button class="btn main-act" data-do="ask-go">Ask the team</button>`,
    )
  },
  'ask-go'() {
    closePop()
    S.asked = true
    draw()
  },
  asker(el) {
    S.asker = Boolean(el.dataset.v)
    draw()
  },
  know() {
    S.know = stage.querySelector('#know').value
    draw()
  },
  design(el) {
    S.design = el.dataset.id
    draw(`[data-do="design"][data-id="${S.design}"]`)
  },
  tab(el) {
    S.tab = el.dataset.id
    draw(`[data-do="tab"][data-id="${S.tab}"]`)
  },
  switch(el) {
    W[el.dataset.id] = !W[el.dataset.id]
    draw(`[data-do="switch"][data-id="${el.dataset.id}"]`)
  },
  pick() {
    const order = W.type === 'welcome' ? [null, 'portrait'] : [null, 'table', 'lounge', 'desks']
    W.pic = order[(order.indexOf(W.pic) + 1) % order.length]
    W.alt = W.pic ? (PHOTOS[W.pic] ?? W.name) : ''
    W.credit = W.pic ? 'Priya' : ''
    W.may = false
    draw('[data-do="pick"]')
  },
  mic(el) {
    const id = el.dataset.id
    const words = (id === 'head' ? SPOKEN.head[W.type] : SPOKEN.line).split(' ')
    const box = stage.querySelector(`#w-${id}`)
    el.setAttribute('aria-pressed', 'true')
    box.value = ''
    let n = 0
    const next = () => {
      if (!box.isConnected) return
      box.value = words.slice(0, ++n).join(' ')
      box.dispatchEvent(new Event('input', { bubbles: true }))
      if (n < words.length) setTimeout(next, 180)
      else el.setAttribute('aria-pressed', 'false')
    }
    setTimeout(next, 400)
  },
  later() {
    toast('Kept as a draft. Only you see it.')
  },
  showit() {
    const tick = stage.querySelector('#w-may')
    if (tick && !tick.checked) {
      tick.closest('.tick').classList.add('wrong')
      tick.focus()
      return toast('Tick that we may use the photo first.')
    }
    const many = { Everyone: 15, Design: 5, Delivery: 4, 'Business development': 3 }[W.who]
    const when = W.from === 'now' ? 'They see it at once' : 'They see it from Mon 25 Jan, 8 am'
    pop(
      W.from === 'now' ? 'Show it now?' : 'Show it on Monday?',
      `<p>${W.who === 'Everyone' ? `All ${many} people` : `${many} people in ${esc(W.who)}`} will see it. ${when}${W.tv && W.who === 'Everyone' ? ', on the office screen too' : ''}. You can change it or take it down later.</p>`,
      `${cancel}<button class="btn main-act" data-do="show-go">${W.from === 'now' ? 'Show it' : 'Plan it'}</button>`,
    )
  },
  'show-go'() {
    closePop()
    if (W.from !== 'now') return toast('Planned for Mon 25 Jan, 8 am.')
    S.posted = draft()
    go('front')
    toast('Your announcement is on News.', () => {
      S.posted = null
    })
  },
  close: () => closePop(),
  'tv-play'(el) {
    TV.playing = !TV.playing
    el.innerHTML = TV.playing ? `${icon('pause')} Pause` : `${icon('play')} Play`
  },
  'tv-next': () => tvShow(TV.at + 1),
}

/* ---- Drawing ------------------------------------------------------------------------------------------------ */
function fit() {
  const paper = stage.querySelector('.paper')
  if (!paper) return
  const room = paper.clientWidth - 2 * parseFloat(getComputedStyle(paper).paddingLeft)
  const width = room < 480 ? 390 : 800
  paper.firstElementChild.style.cssText = phone() ? '' : `width:${width}px;zoom:${room / width}`
}
window.addEventListener('resize', fit)
let seen = new Set() // a part fades in once, the first time its page opens
function draw(focus) {
  const main = stage.querySelector('.main')
  const top = main?.scrollTop ?? 0
  const at = document.activeElement?.closest?.('.stage') ? keyOf(document.activeElement) : null
  stage.dataset.device = S.device
  stage.dataset.theme = S.theme
  stage.classList.toggle('is-tv', S.screen === 'tv')
  stage.innerHTML = PAGES[S.screen]() + '<div class="toasts" role="status"></div>'
  const fresh = !seen.has(S.screen)
  seen.add(S.screen)
  stage.querySelectorAll('[data-fade]').forEach((el) => {
    if (fresh) {
      el.classList.add('fade')
      el.style.setProperty('--n', Math.min(7, Number(el.dataset.fade)))
    }
  })
  const now = stage.querySelector('.main')
  if (now) now.scrollTop = top
  fit()
  const want = focus ?? at
  if (want) stage.querySelector(want)?.focus({ preventScroll: true })
  bar()
}
function keyOf(el) {
  const { do: what, id, to } = el.dataset ?? {}
  if (!what) return el.id ? `#${el.id}` : null
  return `[data-do="${what}"]${id ? `[data-id="${id}"]` : ''}${to ? `[data-to="${to}"]` : ''}`
}
function go(screen) {
  S.screen = screen
  S.menuOpen = false
  TV.last = 0
  TV.ms = 0
  if (SCREENS.some(([id]) => id === screen)) history.replaceState(null, '', `#${screen}`)
  draw()
  const main = stage.querySelector('.main')
  if (main) {
    main.scrollTop = 0
    main.focus({ preventScroll: true })
  }
  if (screen === 'tv') requestAnimationFrame(tvTick)
}

/* ---- The mockup's own bar ------------------------------------------------------------------------------------- */
const mock = document.querySelector('.mock')
function bar() {
  const set = (name, now, list, cls = '') =>
    `<div class="set ${cls}" role="group" aria-label="${name}">${list
      .map(
        ([v, label, pic]) =>
          `<button data-set="${name}" data-v="${v}" aria-pressed="${v === now}" title="${label}" aria-label="${label}">${pic ? icon(pic) : ''}${pic ? `<span>${label}</span>` : label}</button>`,
      )
      .join('')}</div>`
  const at = mock.contains(document.activeElement) ? document.activeElement : null
  const key = at?.dataset?.set ? `[data-set="${at.dataset.set}"][data-v="${at.dataset.v}"]` : at ? 'select' : null
  const current = S.screen === 'post' ? 'front' : S.screen
  mock.innerHTML = `<b>News mockup</b><label class="pick"><span class="sr">Screen</span><select>${SCREENS.map(
    ([id, name], i) => `<option value="${id}" ${id === current ? 'selected' : ''}>${i + 1}. ${name}</option>`,
  ).join('')}</select></label><span class="grow"></span>
    ${set('Big story', S.hero, [
      ['a', 'A', ''],
      ['b', 'B', ''],
    ])}
    ${set(
      'Size',
      S.device,
      [
        ['laptop', 'Laptop', 'monitor'],
        ['phone', 'Phone', 'smartphone'],
      ],
      'device',
    )}
    ${set('Look', S.theme, [
      ['light', 'Light', 'sun'],
      ['dark', 'Dark', 'moon'],
    ])}`
  const ab = mock.querySelectorAll('[data-set="Big story"]')
  ab[0].innerHTML = 'Big story A'
  ab[1].innerHTML = 'B'
  ab[0].title = 'The photo beside the words'
  ab[1].title = 'The photo across the page, with the words under it'
  ab[0].setAttribute('aria-label', 'Big story A: the photo beside the words')
  ab[1].setAttribute('aria-label', 'Big story B: the photo across the page')
  if (key) mock.querySelector(key)?.focus()
}
mock.addEventListener('change', (e) => {
  if (e.target.matches('select')) go(e.target.value)
})
mock.addEventListener('click', (e) => {
  const b = e.target.closest('[data-set]')
  if (!b) return
  if (b.dataset.set === 'Big story') {
    S.hero = b.dataset.v
    if (!['front', 'designs', 'write'].includes(S.screen)) S.screen = 'front'
  }
  if (b.dataset.set === 'Size') S.device = b.dataset.v
  if (b.dataset.set === 'Look') S.theme = b.dataset.v
  draw()
})

/* ---- Events in the app ------------------------------------------------------------------------------------------- */
stage.addEventListener('click', (e) => {
  const el = e.target.closest('[data-do]')
  if (!el) return
  e.preventDefault()
  DO[el.dataset.do]?.(el)
})
stage.addEventListener('input', (e) => {
  const el = e.target
  if (el.matches('[data-slide]')) {
    el.closest('.ba').style.setProperty('--at', `${el.value}%`)
    el.setAttribute('aria-valuetext', `${el.value}% before, ${100 - el.value}% after`)
    return
  }
  if (el.name === 'type') {
    W.type = el.value
    ;[W.head, W.line, W.button] = SAMPLE[W.type]
    W.pic = W.type === 'win' ? 'lounge' : null
    W.alt = W.pic ? PHOTOS[W.pic] : ''
    W.credit = W.pic ? 'Priya' : ''
    W.may = false
    draw()
    stage.querySelector('input[name="type"]:checked').focus()
    return
  }
  if (el.id === 'w-may') {
    W.may = el.checked
    el.closest('.tick').classList.remove('wrong')
    return
  }
  if (el.dataset.w) {
    W[el.dataset.w] = el.value
    if (el.tagName === 'SELECT') return draw(`#${el.id}`)
    stage.querySelector('.fit').innerHTML = preview()
    const saved = stage.querySelector('[data-saved]')
    saved.textContent = 'Saving…'
    clearTimeout(DO.saving)
    DO.saving = setTimeout(() => {
      saved.textContent = 'Draft saved'
    }, 600)
  }
})
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closePop()
  if (e.key === 'Tab') {
    const box = stage.querySelector('.pop')
    if (!box) return
    const all = [...box.querySelectorAll('button, input, select')]
    const first = all[0]
    const last = all[all.length - 1]
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault()
      last.focus()
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault()
      first.focus()
    }
  }
})
window.addEventListener('hashchange', () => {
  const to = location.hash.slice(1)
  if (SCREENS.some(([id]) => id === to) && to !== S.screen) go(to)
})

setTimeout(() => {
  S.opened = true
  stage.querySelector('.menu .count')?.remove()
}, 2500)

const start = location.hash.slice(1)
go(SCREENS.some(([id]) => id === start) ? start : 'front')
