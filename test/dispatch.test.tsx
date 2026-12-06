import * as React from 'react';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { DispatchesFeedDocumentSchema, DispatchPayloadSchema, type DispatchPayload, MarkSchema, SPONSOR_LOCKUPS, SponsorSchema, dispatchArchiveKey, parseDispatchDraft } from '../src/dispatch.ts';
import { DispatchView, SponsorLockup, clipHeading, clipKind, clipLength, linkLabel, placeOf, plainText, watchFor } from '../src/ui/dispatch.tsx';
const fixture = JSON.parse(readFileSync(new URL('./fixtures/dispatches.json', import.meta.url), 'utf8'));
const records = DispatchesFeedDocumentSchema.parse(fixture).records;
test('the Studio schema-2 writer fixture draws all six operational kinds', () => {
  assert.deepEqual(records.map(row => row.payload.kind), ['update','gallery','quote','checkpoint','video','video','recap']);
  for (const row of records) {
    const before = JSON.stringify(row.payload);
    const html = renderToStaticMarkup(<DispatchView dispatch={row.payload} />);
    assert.ok(html.includes('live-entry'));
    assert.ok(!html.includes('authorship'));
    assert.equal(JSON.stringify(row.payload), before);
  }
  const quote = renderToStaticMarkup(<DispatchView dispatch={records[2].payload} />);
  assert.ok(quote.includes('Sabrina Howells, #172'));
  const recap = renderToStaticMarkup(<DispatchView dispatch={records.find(row => row.payload.kind === 'recap')!.payload} />);
  assert.ok(recap.includes('The first checkpoint'));
  assert.ok(recap.includes('OPEN · THE STORY'));
  assert.ok(recap.includes('ALL TEAMS IN CAMP'));
});
test('a quote may lead in with context, drawn over its words; no other kind carries any', () => {
  const quote = records[2].payload;
  const html = renderToStaticMarkup(<DispatchView dispatch={{ ...quote, context: 'Team 172 are rookies.\n\nShe navigates.' }} />);
  const lead = html.indexOf('<p class="live-entry__text live-entry__context">Team 172 are rookies.\n\nShe navigates.</p>');
  assert.ok(lead > 0 && lead < html.indexOf('<blockquote>'));
  assert.ok(!renderToStaticMarkup(<DispatchView dispatch={quote} />).includes('live-entry__context'));
  assert.throws(() => DispatchPayloadSchema.parse({ ...records[0].payload, context: 'Not on an update.' }));
});

test('a post may be pinned; absent, it is not', () => {
  assert.equal(DispatchPayloadSchema.parse({ ...records[0].payload, pinned: true }).pinned, true);
  assert.equal(DispatchPayloadSchema.parse(records[0].payload).pinned, undefined);
  assert.throws(() => DispatchPayloadSchema.parse({ ...records[0].payload, pinned: 'yes' }));
});

test('a quote highlights the words it marks and keeps the rest', () => {
  const quote = records[2].payload;
  const marked = renderToStaticMarkup(<DispatchView dispatch={{ ...quote, text: '**A lot different than Ohio.** But I feel good now.' }} />);
  assert.ok(marked.includes('<blockquote>“<mark class="live-entry__quote-mark">A lot different than Ohio.</mark> But I feel good now.”</blockquote>'));
  assert.equal(plainText('**A lot different.** Fine.'), 'A lot different. Fine.');
});

test('a quote is the navy band: the star, its words in one pair of marks, and who said it', () => {
  const quote = records[2].payload;
  const typed = renderToStaticMarkup(<DispatchView dispatch={quote} />);
  assert.ok(typed.includes('<article class="live-entry live-entry--quote navy-flat">'));
  assert.ok(typed.includes('<figure class="rr-quote on-dark live-entry__quote"><span class="rr-star live-entry__star" aria-hidden="true"></span><blockquote>“Now she hands me the map and says find this ridge.”</blockquote><cite><span class="live-entry__speaker">Sabrina Howells, #172</span></cite></figure>'));
  const transcribed = renderToStaticMarkup(<DispatchView dispatch={{ ...quote, text: 'What is a road? What is a topo line?' }} />);
  assert.ok(transcribed.includes('<blockquote>“What is a road? What is a topo line?”</blockquote>'));
  const partner = renderToStaticMarkup(<DispatchView dispatch={{ ...quote, source: 'sponsor', sponsor: 'pirelli' }} />);
  assert.ok(partner.includes('live-entry--partner'));
  assert.ok(!partner.includes('live-entry--quote'));
  assert.ok(partner.includes('<blockquote>'));
});
test('a closed day\'s archive parses with the live document\'s shape, and its key has to name the document\'s day', () => {
  assert.equal(dispatchArchiveKey(2026, 3), 'rebelle_live.dispatches.2026.day3');
  const archive = { ...fixture, feed_key: dispatchArchiveKey(2026, fixture.day) };
  assert.equal(DispatchesFeedDocumentSchema.safeParse(archive).success, true);
  assert.equal(DispatchesFeedDocumentSchema.safeParse({ ...archive, day: fixture.day === 0 ? 1 : 0 }).success, false);
  assert.equal(DispatchesFeedDocumentSchema.safeParse({ ...fixture, feed_key: 'rebelle_live.dispatches.2025' }).success, false);
  for (const key of ['rebelle_live.dispatches.2026.day9', 'rebelle_live.dispatches.2026.day03', 'rebelle_live.dispatches.2026.day', 'rebelle_live.dispatches.day3']) {
    assert.equal(DispatchesFeedDocumentSchema.safeParse({ ...fixture, feed_key: key }).success, false, key);
  }
});
test('nullable fields normalize at the draft boundary, while the wire stays strict', () => {
  const minimal = { posted_at:'2026-09-12T12:00:00Z', source:'hq', kind:'update', text:'Fixture', day:0, authorship:'human' };
  assert.equal(DispatchPayloadSchema.safeParse(minimal).success, false);
  assert.equal(parseDispatchDraft(minimal).photos, null);
  assert.throws(() => parseDispatchDraft({...minimal, telling:[]}));
});
test('photo resolution never falls back to an outbound URL in a private preview', () => {
  const dispatch = records[1].payload;
  const missing = renderToStaticMarkup(<DispatchView dispatch={dispatch} photoUrl={() => null} />);
  assert.ok(missing.includes('Photograph unavailable'));
  assert.ok(missing.includes('Regine Trias'));
  assert.ok(!missing.includes('<img'));
  assert.ok(!missing.includes('media.rebellerally.com'));
  const loaded = renderToStaticMarkup(<DispatchView dispatch={dispatch} photoUrl={() => 'data:image/jpeg;base64,/9j/'} />);
  assert.ok(loaded.includes('data:image/jpeg;base64,/9j/'));
  const sized = renderToStaticMarkup(<DispatchView dispatch={dispatch} photoUrl={() => null} photoSources={() => ({ srcSet: 'a.jpg 640w', sizes: '100vw' })} />);
  assert.ok(!sized.includes('<img'), 'a host\'s other sizes never stand in for a photo the preview could not resolve');
});
test('a host\'s other sizes let the browser pick a copy, and the photo\'s own address stays the fallback', () => {
  const url = 'https://rebelle.example/images/f4e20456-d961-473d-8c3f-5b3d16db6abd/1280';
  const sources = { srcSet: `${url.replace(/1280$/, '640')} 640w, ${url} 1280w`, sizes: '(max-width: 759px) calc(100vw - 32px), 553px' };
  const gallery = { ...records[1].payload, photos: [{ url, credit: 'Regine Trias' }] };
  const widget = { ...records[0].payload, photos: [{ url, credit: 'Regine Trias' }] };
  for (const dispatch of [gallery, widget]) {
    const html = renderToStaticMarkup(<DispatchView dispatch={dispatch} photoSources={(photo) => (photo.url === url ? sources : null)} />);
    assert.ok(html.includes(`<img srcSet="${sources.srcSet}" sizes="${sources.sizes}" src="${url}"`), html);
  }
  const plain = renderToStaticMarkup(<DispatchView dispatch={gallery} />);
  assert.ok(plain.includes(`<img src="${url}"`) && !plain.includes('srcSet') && !plain.includes('sizes='));
});
test('a photo carries the studio\'s alt and title: the alt is drawn, the title names the button that opens it', () => {
  const url = 'https://rebelle.example/images/f4e20456-d961-473d-8c3f-5b3d16db6abd/1280';
  const described = { url, credit: 'Regine Trias', alt: 'A tan pickup crosses a dry wash under low cloud.', title: 'Crossing the wash' };
  for (const dispatch of [{ ...records[1].payload, photos: [described] }, { ...records[0].payload, photos: [described] }]) {
    assert.equal(DispatchPayloadSchema.safeParse(dispatch).success, true);
    const html = renderToStaticMarkup(<DispatchView dispatch={dispatch} />);
    assert.ok(html.includes('aria-label="Open photo — Crossing the wash"'), html);
    assert.ok(html.includes('alt="A tan pickup crosses a dry wash under low cloud."'), html);
  }
  const unnamed = { ...records[1].payload, photos: [{ ...described, alt: null, title: null }] };
  assert.equal(DispatchPayloadSchema.safeParse(unnamed).success, true);
  const plain = renderToStaticMarkup(<DispatchView dispatch={unnamed} />);
  assert.ok(plain.includes('aria-label="Open photo — Regine Trias"') && plain.includes('alt=""'), plain);
  assert.equal(DispatchPayloadSchema.safeParse({ ...unnamed, photos: [{ url, credit: 'Regine Trias', alt: '' }] }).success, false);
});
test('a host is told which frame each photo sits in, so it can crop around the focus point', () => {
  const photo = (n: number) => ({ url: `https://rebelle.example/images/f4e20456-d961-473d-8c3f-5b3d16db6ab${n}/1280`, credit: 'Regine Trias' });
  const frames = (dispatch: DispatchPayload) => [...renderToStaticMarkup(
    <DispatchView dispatch={dispatch} photoSources={(_, frame) => ({ srcSet: `${frame}.jpg 640w`, sizes: '100vw' })} />,
  ).matchAll(/srcSet="([^"]+)\.jpg 640w"/g)].map((match) => match[1]);
  assert.deepEqual(frames({ ...records[1].payload, photos: [photo(1)] }), ['own']);
  assert.deepEqual(frames({ ...records[1].payload, photos: [photo(1), photo(2)] }), ['1:1', '1:1']);
  assert.deepEqual(frames({ ...records[1].payload, photos: [photo(1), photo(2), photo(3)] }), ['4:3', '4:3', '4:3']);
  assert.deepEqual(frames({ ...records[0].payload, photos: [photo(1)] }), ['16:9']);
});
test('a set of four or more stands two to a row, and an odd one out leads it wide', () => {
  const photo = (n: number) => ({ url: `https://rebelle.example/images/f4e20456-d961-473d-8c3f-5b3d16db6a${String(n).padStart(2, '0')}/1280`, credit: 'Regine Trias' });
  const render = (count: number) => renderToStaticMarkup(
    <DispatchView dispatch={{ ...records[1].payload, photos: Array.from({ length: count }, (_, n) => photo(n)) }} photoSources={(_, frame) => ({ srcSet: `${frame}.jpg 640w`, sizes: '100vw' })} />,
  );
  const frames = (html: string) => [...html.matchAll(/srcSet="([^"]+)\.jpg 640w"/g)].map((match) => match[1]);
  assert.ok(!render(3).includes('live-entry__photos--grid'));
  assert.deepEqual(frames(render(4)), ['4:3', '4:3', '4:3', '4:3']);
  assert.ok(render(4).includes('live-entry__photos--grid') && !render(4).includes('--lead'));
  assert.deepEqual(frames(render(9)), ['16:9', '4:3', '4:3', '4:3', '4:3', '4:3', '4:3', '4:3', '4:3']);
  assert.equal(render(9).match(/live-entry__photo--lead/g)!.length, 1);
});
test('text is literal, generated authorship stays private, and unsafe URLs refuse', () => {
  const dispatch = {...records[0].payload, text:'<script>alert(1)</script> **literal**', authorship:'ai-assisted' as const};
  const html = renderToStaticMarkup(<DispatchView dispatch={dispatch} />);
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(html.includes('**literal**'));
  assert.ok(!html.includes('ai-assisted'));
  for (const url of ['javascript:alert(1)', 'data:image/svg+xml,<svg/>', '//other.example/image']) {
    assert.throws(() => parseDispatchDraft({...dispatch, photos:[{url,credit:'Fixture'}]}));
  }
});
test('a host that plays a clip in place draws its player above the clip\'s words, and null keeps the row', () => {
  const video = {provider:'hosted' as const, video_id:'c207246a-b190-4890-ae77-b0ddde8efac3', title:'Instagram story · Oct 12, 2025 · 6:15 PM', duration:61};
  const dispatch = {...records[4].payload, text:'Chrissie Beavis on Day 2', panel:'media' as const, video};
  const inline = renderToStaticMarkup(<DispatchView dispatch={dispatch} onOpenVideo={() => {}} clipPlayer={() => <video data-player="" />} />);
  assert.match(inline, /<div class="live-clip live-clip--player"><video data-player=""><\/video><span class="live-clip__words"><span class="live-clip__meta">STORY · 1:01<\/span><span class="live-clip__title">Chrissie Beavis on Day 2<\/span>/);
  assert.ok(!inline.includes('<button type="button" class="live-clip'));
  const row = renderToStaticMarkup(<DispatchView dispatch={dispatch} onOpenVideo={() => {}} clipPlayer={() => null} />);
  assert.ok(row.includes('<button type="button" class="live-clip') && !row.includes('live-clip--player'));
  const spoken = renderToStaticMarkup(<DispatchView dispatch={{...dispatch, attribution:'Chrissie Beavis'}} onOpenVideo={() => {}} clipPlayer={() => <video data-player="" />} />);
  assert.ok(spoken.includes('<div class="live-clip live-clip--player"><video data-player=""></video></div>') && !spoken.includes('Watch'));
});
test('a hosted clip is the same row, titled by the post, its still from the host', () => {
  const video = {provider:'hosted' as const, video_id:'c207246a-b190-4890-ae77-b0ddde8efac3', title:'Instagram story · Oct 12, 2025 · 6:15 PM', duration:61};
  const dispatch = {...records[4].payload, text:'Chrissie Beavis on Day 2', link:'https://www.instagram.com/stories/highlights/1/', panel:'media' as const, video};
  const reader = renderToStaticMarkup(<DispatchView dispatch={dispatch} onOpenVideo={() => {}} videoPoster={(clip) => `/videos/${clip.video_id}/poster`} />);
  assert.ok(reader.includes('<button type="button" class="live-clip">'));
  assert.ok(reader.includes('src="/videos/c207246a-b190-4890-ae77-b0ddde8efac3/poster"'));
  assert.ok(reader.includes('STORY · 1:01'));
  assert.ok(reader.includes('<span class="live-clip__title">Chrissie Beavis on Day 2</span>'));
  assert.ok(!reader.includes('Instagram story ·'), 'the shelf name stays in the studio');
  assert.ok(!reader.includes('instagram.com'), 'no link out to the same clip');
  const placeholder = renderToStaticMarkup(<DispatchView dispatch={{...dispatch, video:{...video, video_id:null}}} />);
  assert.ok(placeholder.includes('Coming soon'));
  assert.ok(!placeholder.includes('<iframe') && !placeholder.includes('<video') && !placeholder.includes('<button type="button" class="live-clip'));
});

test('a tall clip is its still and play mark, with no Watch beside it', () => {
  const video = {provider:'youtube' as const, video_id:'abcdefghijk', title:'A Short', duration:30};
  const dispatch = {...records[4].payload, text:'Up on the Hammers', panel:'media' as const, video:{...video, title:'#shorts A Short'}};
  const tall = renderToStaticMarkup(<DispatchView dispatch={dispatch} onOpenVideo={() => {}} />);
  assert.ok(tall.includes('live-clip--portrait') && !tall.includes('live-clip__watch'));
});
test('a clip post naming its speaker keeps the words whole and plays the clip from one link', () => {
  const video = {provider:'hosted' as const, video_id:'225b26fa-3dd7-41ca-9fe4-c3859c00584c', title:'Day 6 competition update · Chrissie Beavis', duration:57};
  const dispatch = {...records[4].payload, title:'Competition update', text:'So, I\'d like everyone at home to know.\n\nToday it\'s different.', attribution:'Chrissie Beavis', link:'https://www.instagram.com/p/DefAUGuvZ6X/', panel:null, video};
  const reader = renderToStaticMarkup(<DispatchView dispatch={dispatch} onOpenVideo={() => {}} />);
  assert.ok(reader.includes('<p class="live-entry__text">So, I&#x27;d like everyone at home to know.\n\nToday it&#x27;s different.</p>'));
  assert.ok(!reader.includes('live-clip'), 'no still beside the words');
  assert.ok(reader.includes('Watch · 0:57'));
  assert.ok(!reader.includes('instagram.com'), 'no link out to the same clip');
  assert.ok(!renderToStaticMarkup(<DispatchView dispatch={{...dispatch, attribution:null}} onOpenVideo={() => {}} />).includes('Watch · 0:57'), 'an unnamed clip keeps its row');
});

test('a flyover is headed Mapbox Flyover and plays full width, unless the post names itself', () => {
  const video = {provider:'hosted' as const, video_id:'04bdf9bc-ac28-4d62-9228-b73b4b783cfc', title:'Flyover · Prologue course', duration:163};
  const dispatch = {...records[4].payload, title:null, stats:null, text:'The Prologue course from above.', panel:'media' as const, video};
  const reader = renderToStaticMarkup(<DispatchView dispatch={dispatch} onOpenVideo={() => {}} />);
  assert.ok(reader.includes('<h3 class="live-entry__highlight">Mapbox Flyover</h3>'));
  assert.ok(reader.includes('class="live-clip live-clip--wide"'));
  assert.ok(renderToStaticMarkup(<DispatchView dispatch={{...dispatch, title:'Day 1 from above'}} onOpenVideo={() => {}} />).includes('>Day 1 from above</h3>'));
  const story = renderToStaticMarkup(<DispatchView dispatch={{...dispatch, video:{...video, title:'Instagram story · Oct 9, 2026'}}} onOpenVideo={() => {}} />);
  assert.ok(!story.includes('Mapbox Flyover') && !story.includes('live-clip--wide'));
});

test('a partner\'s film stands full width under the post\'s words, named by its own title', () => {
  const video = {provider:'hosted' as const, video_id:'bec52eb1-57dd-41f6-b4dc-13c68c0c5db3', title:'Iridium, Deutsche Telekom and Toyota', duration:45};
  const dispatch = {...records[4].payload, title:null, stats:null, source:'sponsor' as const, sponsor:'iridium', text:'Day 1 is presented by Iridium.', video};
  const reader = renderToStaticMarkup(<DispatchView dispatch={dispatch} onOpenVideo={() => {}} />);
  assert.ok(reader.includes('<p class="live-entry__text">Day 1 is presented by Iridium.</p>'));
  assert.ok(reader.includes('class="live-clip live-clip--wide"'));
  assert.ok(reader.includes('<span class="live-clip__title">Iridium, Deutsche Telekom and Toyota</span>'));
  assert.ok(reader.indexOf('live-entry__text') < reader.indexOf('live-clip'));
});

test('a live show is headed by which show it is and plays full width', () => {
  const video = {provider:'youtube' as const, video_id:'a91BF9BEJ6Y', title:'Evening show · Day 1', duration:null};
  assert.equal(clipKind(video), 'LIVE SHOW');
  assert.equal(clipHeading(video), 'Evening Show');
  assert.equal(clipHeading({...video, title:'Morning show · Prologue · LIVE'}), 'Morning Show');
  assert.equal(clipHeading({...video, title:'2025 Rebelle Rally LIVE', duration:3412}), 'Live Show');
  assert.equal(clipHeading({...video, title:'The Rebelle Format', duration:300}), null);
  const dispatch = {...records[4].payload, title:null, stats:null, text:'Catch up on the day.', panel:'media' as const, video};
  const reader = renderToStaticMarkup(<DispatchView dispatch={dispatch} onOpenVideo={() => {}} />);
  assert.ok(reader.includes('<h3 class="live-entry__highlight">Evening Show</h3>'));
  assert.ok(reader.includes('class="live-clip live-clip--wide"'));
});

test('a YouTube Short stands tall', () => {
  const dispatch = {...records[4].payload, video:{provider:'youtube' as const, video_id:'lZZpREBCc_M', title:'Entered the chat. #shorts', duration:16}};
  assert.ok(renderToStaticMarkup(<DispatchView dispatch={dispatch} onOpenVideo={() => {}} />).includes('class="live-clip live-clip--portrait"'));
});

test('a YouTube clip is one row that plays in the reader; previews link to YouTube', () => {
  const video = {provider:'youtube' as const, video_id:'7hq77WoZA-w', title:'Rebelle Rally LIVE | DAY 3 START', duration:4315};
  const dispatch = {...records[4].payload, text:video.title, panel:'media' as const, link:'https://www.youtube.com/watch?v=7hq77WoZA-w', video};
  const preview = renderToStaticMarkup(<DispatchView dispatch={dispatch} />);
  assert.ok(preview.includes('<a class="live-clip live-clip--wide" href="https://www.youtube.com/watch?v=7hq77WoZA-w"'));
  const reader = renderToStaticMarkup(<DispatchView dispatch={dispatch} onOpenVideo={() => {}} panelLabels={{media:'LIVE MEDIA'}} onViewPanel={() => {}} />);
  assert.ok(reader.includes('<button type="button" class="live-clip live-clip--wide">'));
  assert.ok(reader.includes('i.ytimg.com/vi/7hq77WoZA-w/hqdefault.jpg'));
  assert.ok(reader.includes('LIVE SHOW · 1:11:55'));
  assert.ok(!reader.includes('youtube.com/watch'), 'no link out to YouTube');
  assert.ok(!reader.includes('SEE LIVE MEDIA'), 'no panel link in the header');
  assert.ok(!reader.includes('live-entry__text'), 'the title is not said twice');
  assert.equal(reader.split('Rebelle Rally LIVE | DAY 3 START').length, 2);
  for (const video_id of [null, undefined]) {
    const placeholder = renderToStaticMarkup(<DispatchView dispatch={{...dispatch, video:{...video, video_id}}} onOpenVideo={() => {}} />);
    assert.ok(placeholder.includes('Coming soon'));
    assert.ok(!placeholder.includes('<button type="button" class="live-clip"'));
  }
});

test('a clip says what kind it is and drops its trailing hashtags', () => {
  assert.equal(clipKind({provider:'youtube', video_id:'lZZpREBCc_M', title:'Entered the chat. #shorts #ineos', duration:16}), 'SHORT');
  assert.equal(clipKind({provider:'youtube', video_id:'lZZpREBCc_M', title:'2025 Rebelle Rally LIVE', duration:3412}), 'LIVE SHOW');
  assert.equal(clipKind({provider:'youtube', video_id:'lZZpREBCc_M', title:'The Day 3 course from above', duration:81}), 'VIDEO');
  assert.equal(clipKind({provider:'hosted', video_id:null, title:'Flyover · Day 3 course', duration:30}), 'VIDEO');
  assert.equal(clipLength(16), '0:16');
  assert.equal(clipLength(4315), '1:11:55');
  const dispatch = {...records[4].payload, text:'From the INEOS team', video:{provider:'youtube' as const, video_id:'lZZpREBCc_M', title:'@Warner-INEOS has entered the chat. #shorts #ineos #offroad', duration:16}};
  const html = renderToStaticMarkup(<DispatchView dispatch={dispatch} onOpenVideo={() => {}} />);
  assert.ok(html.includes('<span class="live-clip__title">@Warner-INEOS has entered the chat.</span>'));
  assert.ok(html.includes('From the INEOS team'), 'post words that differ from the title stay');
});

test('the live envelope names its year and day, including an empty day', () => {
  assert.equal(DispatchesFeedDocumentSchema.parse(fixture).day, 3);
  assert.equal(DispatchesFeedDocumentSchema.safeParse({...fixture, records:[]}).success, true);
  const {day, ...dayless} = fixture;
  assert.equal(DispatchesFeedDocumentSchema.safeParse(dayless).success, false);
  assert.equal(DispatchesFeedDocumentSchema.safeParse({...fixture, feed_key:'rebelle_live.dispatches'}).success, false);
  assert.equal(DispatchesFeedDocumentSchema.safeParse({...fixture, feed_key:'rebelle_live.dispatches.2025'}).success, false);
});

test('a sponsor is a key on the wire, and every sponsor dispatch is a partner highlight', () => {
  const base = {...records[0].payload, source:'sponsor' as const};
  for (const word of ['BILSTEIN', 'jiffy lube', 'jiffy_lube', '-ford', 'ford-', '']) {
    assert.equal(DispatchPayloadSchema.safeParse({...base, sponsor: word}).success, false, word);
  }
  const drawn = renderToStaticMarkup(<DispatchView dispatch={{...base, sponsor:'bilstein'}} />);
  assert.ok(drawn.includes('<article class="live-entry live-entry--partner">'));
  assert.ok(drawn.includes('<h3 class="live-entry__highlight">Partner highlight<span>BILSTEIN</span></h3>'));
  assert.ok(!drawn.includes('live-lockup') && !drawn.includes('rr-chip'), 'the heading names the partner; no pill, no lockup');
  const plain = renderToStaticMarkup(<DispatchView dispatch={{...base, sponsor:'storyteller-overland'}} />);
  assert.ok(plain.includes('<span>STORYTELLER OVERLAND</span>'));
  const hq = renderToStaticMarkup(<DispatchView dispatch={{...base, source:'hq', sponsor:'bilstein'}} />);
  assert.ok(hq.includes('live-brand--bilstein') && !hq.includes('live-entry--partner') && !hq.includes('Partner highlight'));
});
test('a post may carry a title the poster chose, drawn as its heading', () => {
  const base = records[0].payload;
  assert.ok(!('title' in base), 'a document sent before titles existed still parses');
  const titled = renderToStaticMarkup(<DispatchView dispatch={{...base, title:'Day 3 goes to Team 156'}} />);
  assert.ok(titled.includes('<h3 class="live-entry__highlight">Day 3 goes to Team 156</h3>'));
  assert.ok(!renderToStaticMarkup(<DispatchView dispatch={{...base, title:null, stats:null}} />).includes('live-entry__highlight'));
  for (const title of ['', 'x'.repeat(81)]) assert.equal(DispatchPayloadSchema.safeParse({...base, title}).success, false);
  const partner = renderToStaticMarkup(<DispatchView dispatch={{...base, source:'sponsor', sponsor:'bilstein', title:'Ignored'}} />);
  assert.ok(!partner.includes('Ignored'), 'a partner highlight keeps its own heading');
});

test('a stat card\'s kicker heads the post and its title stands over it, both out of the card, which wears no tag', () => {
  const base = {...records[0].payload, title:null, stats:{kicker:'PROLOGUE START ORDER', title:'45 teams', pairs:[{label:'First off', value:'#143'}]}};
  const html = renderToStaticMarkup(<DispatchView dispatch={base} />);
  assert.ok(html.includes('<h3 class="live-entry__highlight">PROLOGUE START ORDER</h3>'));
  assert.ok(!html.includes('WIDGET') && !html.includes('live-widget__kicker'));
  assert.ok(html.includes('<p class="live-widget__title">45 teams</p><div class="live-widget'), 'the title stands over the card, outside it');
  const titled = renderToStaticMarkup(<DispatchView dispatch={{...base, title:'Chosen'}} />);
  assert.ok(titled.includes('>Chosen</h3>') && !titled.includes('PROLOGUE START ORDER'), 'the poster\'s own title wins');
});

test('a host holding the roster names the partner as it is printed', () => {
  const base = {...records[0].payload, source:'sponsor' as const};
  const named = renderToStaticMarkup(<DispatchView dispatch={{...base, sponsor:'warner-ineos'}}
    sponsorFor={(key) => ({ key, name: 'INEOS Grenadier', lockup_key: null })} />);
  assert.ok(named.includes('<span>INEOS Grenadier</span>') && !named.includes('WARNER INEOS'));
  const unknown = renderToStaticMarkup(<DispatchView dispatch={{...base, sponsor:'bilstein'}} sponsorFor={() => null} />);
  assert.ok(unknown.includes('<span>BILSTEIN</span>'));
  assert.deepEqual(Object.keys(SPONSOR_LOCKUPS).length, 9);
});
const white = { url: '/images/7c1f4b0e-2f2a-4c3e-9a1d-0b5e6f7a8c9d/640', alt: 'Ford', width: 2000, height: 750 };
const color = { url: '/images/9d8c7b6a-5f4e-4d3c-8b2a-1c0d9e8f7a6b/640', alt: 'Ford' };
test('a sponsor row on the wire is strict, its link is an http(s) address, and a schema-3 row reads as no marks', () => {
  const row = { key:'ford', name:'Ford', lockup_key:null, tier:'Presenting', blurb:null, link:'https://www.ford.com/', logos: { white, color } };
  assert.deepEqual(SponsorSchema.parse(row), row);
  const { logos: _, ...three } = row;
  assert.deepEqual(SponsorSchema.parse(three), { ...three, logos: { white: null, color: null } });
  assert.deepEqual(SponsorSchema.parse({ ...three, logos: { white: null, color } }).logos, { white: null, color });
  assert.equal(SponsorSchema.safeParse({...row, key:'Ford'}).success, false);
  assert.equal(SponsorSchema.safeParse({...row, link:'javascript:alert(1)'}).success, false);
  assert.equal(SponsorSchema.safeParse({...row, lockup_key:'Jiffy Lube'}).success, false);
  assert.equal(SponsorSchema.safeParse({...row, logo:'x'}).success, false);
  assert.equal(SponsorSchema.safeParse({...row, name:''}).success, false);
  assert.equal(SponsorSchema.safeParse({...row, logos: { white }}).success, false, 'both marks are named, each a mark or null');
  assert.equal(SponsorSchema.safeParse({...row, logos: { white, color, black: null }}).success, false);
  assert.equal(MarkSchema.safeParse({ ...color, width: 800 }).success, false, 'the pixels come as a pair');
  assert.equal(MarkSchema.safeParse({ ...color, width: 0, height: 0 }).success, false);
  assert.equal(MarkSchema.safeParse({ ...color, url: '//evil.example/mark.png' }).success, false);
  assert.equal(MarkSchema.safeParse({ ...color, url: '/\\evil.example/mark.png' }).success, false);
  assert.equal(MarkSchema.safeParse({ ...color, url: 'https://rebellerally.com/mark.png' }).success, false, 'a mark is the site\'s own image route');
  assert.equal(MarkSchema.safeParse({ ...color, url: '/images/9d8c7b6a-5f4e-4d3c-8b2a-1c0d9e8f7a6b/641' }).success, false, 'at a declared width');
  assert.equal(MarkSchema.safeParse({ ...color, alt: '' }).success, false);
  assert.equal(MarkSchema.safeParse({ ...color, alt: 'x'.repeat(201) }).success, false, 'the alt is capped, and the studio writes the name');
  assert.equal(MarkSchema.safeParse({ ...color, alt: 'x'.repeat(200) }).success, true);
  // The same hole on a photo's address: "/\\host" is "//host" to a browser.
  assert.equal(DispatchPayloadSchema.safeParse({ ...records[0].payload, photos: [{ url: '/\\evil.example/a.jpg', credit: 'x' }] }).success, false);
  assert.equal(DispatchPayloadSchema.safeParse({ ...records[0].payload, photos: [{ url: '/photos/a.jpg', credit: 'x' }] }).success, true);
});
test('the white mark keeps the brand ground only where the brand names it dark', () => {
  const css = readFileSync(new URL('../src/ui/dispatch.css', import.meta.url), 'utf8');
  const grounded = [...css.matchAll(/\.live-brand--([a-z-]+)\s*\{[^}]*--live-mark-ground/g)].map((m) => m[1]).sort();
  assert.deepEqual(grounded, ['baja-designs', 'jiffy-lube', 'stryten']);
  assert.match(css, /\.live-lockup--mark \{ background-color: var\(--live-mark-ground, var\(--navy\)\); \}/);
});
test('a badge wears the white mark on a dark ground, presented by wears the colour mark on a plate, and one mark falls back to the other', () => {
  const ford = { key: 'ford', name: 'Ford', lockup_key: null, logos: { white, color } };
  const badge = renderToStaticMarkup(<SponsorLockup sponsor={ford} />);
  assert.ok(badge.includes('class="live-lockup live-lockup--mark"') && badge.includes(`src="${white.url}"`) && badge.includes('width="2000" height="750"'), badge);
  assert.ok(!badge.includes(color.url));
  const presented = renderToStaticMarkup(<SponsorLockup sponsor={ford} variant="presented-by" size="strip" />);
  assert.ok(presented.includes('live-lockup live-lockup--presented-by live-lockup--strip') && presented.includes(`src="${color.url}"`) && presented.includes('alt="Ford"'), presented);
  assert.ok(!presented.includes('width='), 'an SVG mark carries no pixels');
  const drawn = renderToStaticMarkup(<SponsorLockup sponsor={{ key: 'bilstein', name: 'Bilstein', logos: { white, color: null } }} variant="presented-by" />);
  assert.ok(drawn.includes('live-lockup live-lockup--mark live-brand--bilstein') && drawn.includes(white.url), 'no colour mark: the white one on the brand ground');
  const colourOnly = renderToStaticMarkup(<SponsorLockup sponsor={{ key: 'bilstein', name: 'Bilstein', logos: { white: null, color } }} />);
  assert.ok(colourOnly.includes('>BILSTEIN<') && !colourOnly.includes('<img'), 'a badge never wears the colour mark');
  const chip = renderToStaticMarkup(<SponsorLockup sponsor={{ key: 'jeep', name: 'Jeep', logos: { white: null, color: null } }} variant="presented-by" />);
  assert.ok(chip.includes('rr-chip rr-chip--neutral') && chip.includes('JEEP'));
  const base = {...records[0].payload, source:'sponsor' as const, sponsor: 'ford'};
  const card = renderToStaticMarkup(<DispatchView dispatch={base} sponsorFor={() => ford} />);
  assert.ok(card.includes('<span>Ford</span>') && !card.includes(white.url), 'a partner highlight wears no mark; the sponsor strip does');
});

test('a link says where it goes, and its arrow says it leaves the page', () => {
  const post = (fields: object) => parseDispatchDraft({ posted_at: '2025-10-17T19:30:00-07:00', source: 'team', kind: 'update', text: 'Hi', day: 8, authorship: 'human', ...fields });
  assert.equal(linkLabel('https://mailchi.mp/rebellerally/2025-rebelle-rally-day-8', post({}), null), 'READ THE DAY 8 FIELD UPDATE');
  assert.equal(linkLabel('https://mailchi.mp/rebellerally/prologue', post({ day: 0 }), null), 'READ THE PROLOGUE FIELD UPDATE');
  assert.equal(linkLabel('https://www.youtube.com/watch?v=HDuIcnS81dA&t=409s', post({ source: 'hq' }), null), 'WATCH THIS MOMENT ON THE BROADCAST');
  assert.equal(linkLabel('https://www.youtube.com/watch?v=HDuIcnS81dA', post({ source: 'hq' }), null), 'WATCH THE SHOW');
  assert.equal(linkLabel('https://www.instagram.com/p/abc/', post({}), null), 'SEE IT ON INSTAGRAM');
  const posted = Date.parse('2025-10-17T19:30:00-07:00');
  assert.equal(linkLabel('https://www.instagram.com/rebellerally/live/', post({}), null, posted + 10 * 60_000), 'WATCH LIVE ON INSTAGRAM');
  assert.equal(linkLabel('https://www.instagram.com/rebellerally/live/', post({}), null, posted + 2 * 3600_000), 'SEE IT ON INSTAGRAM');
  assert.equal(linkLabel('https://www.rebellerally.com/news/day-8', post({}), null), 'READ THE FULL STORY');
  assert.equal(linkLabel('https://www.rebellerally.com/mini/#enter', post({}), null), 'ENTER THE GIVEAWAY');
  assert.equal(linkLabel('https://www.rebellerally.com/giveaway/', post({}), null), 'ENTER THE GIVEAWAY');
  assert.equal(linkLabel('https://www.rebellerally.com/mini/rules/', post({}), null), 'READ THE FULL STORY');
  assert.equal(linkLabel('https://rebelle.elementalsugar.com/blog/2025-rebelle-rally-field-update-day-8-presented-by-pennzoil/', post({}), null), 'READ THE DAY 8 FIELD UPDATE');
  assert.equal(linkLabel('https://pennzoil.com/rebelle', post({ source: 'sponsor', sponsor: 'pennzoil' }), { key: 'pennzoil', name: 'Pennzoil' }), 'VISIT PENNZOIL');
  assert.equal(linkLabel('https://www.rebellerally.com/blog/mini-usa-joins/', post({ source: 'sponsor', sponsor: 'bmw' }), { key: 'bmw', name: 'MINI' }), 'READ THE FULL STORY');
  assert.equal(linkLabel('https://example.org/x', post({}), null), 'READ MORE ON EXAMPLE.ORG');
  const html = renderToStaticMarkup(<DispatchView dispatch={post({ link: 'https://mailchi.mp/rebellerally/day-8', panel: 'media' })} />);
  assert.ok(/READ THE DAY 8 FIELD UPDATE <svg class="live-entry__arrow" viewBox="0 0 16 16" aria-hidden="true">/.test(html));
  assert.ok(/SEE MEDIA <svg class="live-entry__arrow live-entry__arrow--panel" viewBox="0 0 16 16" aria-hidden="true">/.test(html));
});

test('a post linking a giveaway sends its photograph there too; any other post opens the photo', () => {
  const post = (link: string) => parseDispatchDraft({ posted_at: '2026-10-14T12:00:00-07:00', source: 'hq', kind: 'update', text: 'Hi', day: 6, authorship: 'human',
    link, photos: [{ url: '/images/24331f8d-0000-4000-8000-000000000000/1280', credit: 'Rebelle Rally' }] });
  const entry = renderToStaticMarkup(<DispatchView dispatch={post('https://www.rebellerally.com/mini/#enter')} onOpenPhoto={() => {}} />);
  assert.ok(entry.includes('<a class="live-entry__photo" href="https://www.rebellerally.com/mini/#enter" target="_blank"'), entry);
  assert.ok(entry.includes('ENTER THE GIVEAWAY <svg') && !entry.includes('Open photo'), entry);
  const story = renderToStaticMarkup(<DispatchView dispatch={post('https://www.rebellerally.com/news/day-8')} onOpenPhoto={() => {}} />);
  assert.ok(story.includes('<button type="button" class="live-entry__photo"') && !story.includes('<a class="live-entry__photo"'), story);
});

test('a team with a page is a link to it in a new tab, with its crew; without one the chip filters', () => {
  const dispatch = {...records[0].payload, teams:['156', '999']};
  const html = renderToStaticMarkup(<DispatchView dispatch={dispatch} onFilterTeam={() => {}}
    teamFor={(team) => team === '156' ? { href:'/teams/2025/156/', crew:'Chang / McAdoo' } : null} />);
  assert.ok(html.includes('<a class="live-entry__team" href="/teams/2025/156/" target="_blank" rel="noopener noreferrer"'));
  assert.ok(html.includes('<span class="live-entry__team-number">Team #156</span><span class="live-entry__team-crew">Chang / McAdoo</span>'));
  assert.ok(html.replaceAll('<!-- -->', '').includes('<button type="button" class="rr-chip rr-chip--neutral live-entry__team-chip">#999</button>'));
});

test('a quote on a page that can show a team picks it in place from the speaker line', () => {
  const quote = records[2].payload; // Sabrina Howells, #172
  const picked: string[] = [];
  const html = renderToStaticMarkup(<DispatchView dispatch={quote} onPickTeam={(team) => picked.push(team)}
    teamFor={(team) => ({ href:`/teams/2026/${team}/`, crew:'Howells / Pike' })} />).replaceAll('<!-- -->', '');
  assert.ok(html.includes('<cite><span class="live-entry__speaker">Sabrina Howells</span><button type="button" class="live-entry__speaker-team" aria-label="Team 172, Howells / Pike: show on the page">Team #172</button></cite>'));
  assert.ok(!html.includes('live-entry__teams'));
});

test('a quote names its speaker\'s team on the speaker line, and that team leaves the tag row', () => {
  const quote = records[2].payload; // Sabrina Howells, #172
  const html = renderToStaticMarkup(<DispatchView dispatch={quote}
    teamFor={(team) => ({ href:`/teams/2026/${team}/`, crew:'Howells / Pike' })} />).replaceAll('<!-- -->', '');
  assert.ok(html.includes('<cite><span class="live-entry__speaker">Sabrina Howells</span><a class="live-entry__speaker-team" href="/teams/2026/172/" target="_blank"'));
  assert.ok(html.includes('Team #172 <svg'));
  assert.ok(!html.includes('live-entry__teams'));
  const preview = renderToStaticMarkup(<DispatchView dispatch={quote} />);
  assert.ok(preview.includes('<cite><span class="live-entry__speaker">Sabrina Howells, #172</span></cite>'));
  assert.ok(preview.includes('live-entry__team-chip'));
});

test('a photograph carries its credit, and only a fan repost says what it is', () => {
  const photo = { url:'https://example.com/a.jpg', credit:'Regine Trias' };
  const field = renderToStaticMarkup(<DispatchView dispatch={{...records[1].payload, stats:null, source:'media', photos:[photo]}} />).replaceAll('<!-- -->', '');
  assert.ok(field.includes('Photo · Regine Trias'));
  assert.ok(!field.includes('FIELD DISPATCH'));
  assert.ok(renderToStaticMarkup(<DispatchView dispatch={{...records[1].payload, stats:null, source:'fans', photos:[photo]}} />).includes('FAN REPOST'));
});

test('a photograph credited to Rebelle Rally is a house graphic and carries no credit line', () => {
  const table = { url:'https://example.com/table.png', credit:'Rebelle Rally' };
  const house = renderToStaticMarkup(<DispatchView dispatch={{...records[1].payload, stats:null, source:'hq', photos:[table]}} />);
  assert.ok(!house.includes('live-entry__caption'));
  const mixed = renderToStaticMarkup(<DispatchView dispatch={{...records[1].payload, stats:null, source:'hq', photos:[table, { url:'https://example.com/a.jpg', credit:'Regine Trias' }]}} />).replaceAll('<!-- -->', '');
  assert.ok(mixed.includes('Photo · Regine Trias</span>'));
  assert.ok(!mixed.includes('Photo · Rebelle Rally'));
});

test('a last paragraph opening "Watch for" is the post\'s bold kicker, and nothing else is', () => {
  assert.deepEqual(watchFor('The course.\n\nWatch for: the dunes.'), { body: 'The course.', watch: 'Watch for: the dunes.' });
  assert.deepEqual(watchFor('Watch for: the dunes.'), { body: 'Watch for: the dunes.', watch: null });
  assert.deepEqual(watchFor('First.\n\nTeams watch for the dunes.'), { body: 'First.\n\nTeams watch for the dunes.', watch: null });
  const html = renderToStaticMarkup(<DispatchView dispatch={{ ...records[0].payload, text: 'The course.\n\nWatch for: the dunes.' }} />);
  assert.ok(html.includes('<p class="live-entry__text">The course.</p><p class="live-entry__watch"><strong>Watch for: the dunes.</strong></p>'));
});
test('a host that shows a team in place turns its chips and the words’ own "#148" into buttons that pick it', () => {
  const post = { ...records[0].payload, kind: 'checkpoint' as const, teams: ['148', '107'], text: 'Rookies #148 and #107 found every checkpoint. #999 is not tagged.' };
  const picked: string[] = [];
  const html = renderToStaticMarkup(<DispatchView dispatch={post} onPickTeam={(team) => picked.push(team)}
    teamFor={(team) => ({ href: `/teams/2026/${team}/`, crew: team === '148' ? 'Gerstl / Harkins' : null })} />).replaceAll('<!-- -->', '');
  assert.ok(html.includes('<button type="button" class="live-entry__inline-team" aria-label="Team 148: show on the page">#148</button>'));
  assert.ok(html.includes('<button type="button" class="live-entry__inline-team" aria-label="Team 107: show on the page">#107</button>'));
  assert.ok(html.includes(' #999 is not tagged.'));
  assert.ok(html.includes('<button type="button" class="live-entry__team" aria-label="Team 148, Gerstl / Harkins: show on the page"><span class="live-entry__team-number">Team #148</span><span class="live-entry__team-crew">Gerstl / Harkins</span></button>'));
  assert.ok(!html.includes('href="/teams/2026/148/"'));
  const studio = renderToStaticMarkup(<DispatchView dispatch={post} teamFor={(team) => ({ href: `/teams/2026/${team}/` })} />);
  assert.ok(studio.includes('href="/teams/2026/148/"'));
  assert.ok(!studio.includes('live-entry__inline-team'));
});
test('a link written into the words is drawn as a link in a new tab, beside the tagged "#148", and only http and https count', () => {
  const text = 'Presented by [Jiffy Lube](https://www.jiffylube.com/). Rookies #148 found [the gift card](https://jiffylube.egifter.com/).\n\nNot [a script](javascript:alert(1)).';
  const post = { ...records[0].payload, teams: ['148'], text };
  const html = renderToStaticMarkup(<DispatchView dispatch={post} onPickTeam={() => {}} />).replaceAll('<!-- -->', '');
  assert.ok(html.includes('Presented by <a class="live-entry__inline-link" href="https://www.jiffylube.com/" target="_blank" rel="noopener noreferrer">Jiffy Lube</a>. Rookies <button type="button" class="live-entry__inline-team" aria-label="Team 148: show on the page">#148</button> found <a class="live-entry__inline-link" href="https://jiffylube.egifter.com/" target="_blank" rel="noopener noreferrer">the gift card</a>.'));
  assert.ok(html.includes('Not [a script](javascript:alert(1)).'));
  assert.ok(!html.includes('href="javascript'));
  const watch = renderToStaticMarkup(<DispatchView dispatch={{ ...post, text: 'The course.\n\nWatch for: [the dunes](https://www.rebellerally.com/live/).' }} />);
  assert.ok(watch.includes('<strong>Watch for: <a class="live-entry__inline-link" href="https://www.rebellerally.com/live/"'));
  assert.equal(plainText(text), 'Presented by Jiffy Lube. Rookies #148 found the gift card.\n\nNot [a script](javascript:alert(1)).');
});
test('a host that shows a checkpoint on its map turns the words’ own "CP 1X" into a button, handed the course sheet’s label', () => {
  const post = { ...records[0].payload, teams: ['160'], text: 'Rookie #160 went after CP 1X, and CP7 is next.' };
  const picked: string[] = [];
  const html = renderToStaticMarkup(<DispatchView dispatch={post} onPickTeam={() => {}} onPickCheckpoint={(label) => picked.push(label)} />).replaceAll('<!-- -->', '');
  assert.ok(html.includes('went after <button type="button" class="live-entry__inline-checkpoint" aria-label="CP 1X: show on the map">CP 1X</button>, and <button type="button" class="live-entry__inline-checkpoint" aria-label="CP 7: show on the map">CP7</button> is next.'));
  assert.ok(html.includes('class="live-entry__inline-team"'));
  const plain = renderToStaticMarkup(<DispatchView dispatch={post} />);
  assert.ok(!plain.includes('live-entry__inline-checkpoint'));
});
test('coordinates read as a spot: degrees, minutes and seconds with hemispheres, or two signed decimals', () => {
  const water = placeOf('37° 23′ 4.96″ N, 114° 33′ 14.51″ W')!;
  assert.ok(Math.abs(water.latitude - 37.384711) < 1e-6);
  assert.ok(Math.abs(water.longitude + 114.554031) < 1e-6);
  assert.equal(water.label, '37° 23′ 4.96″ N, 114° 33′ 14.51″ W');
  assert.deepEqual(placeOf('34.9897, -115.6201'), { latitude: 34.9897, longitude: -115.6201, label: '34.9897, -115.6201' });
  const typed = placeOf(`35° 0' 1" S 115°36.5'E`)!;
  assert.ok(Math.abs(typed.latitude + 35.000278) < 1e-6 && Math.abs(typed.longitude - 115.608333) < 1e-6);
  assert.equal(placeOf('95° 0′ N, 114° 33′ W'), null);
  assert.equal(placeOf('Team 148 scored 12.5, 40.25 today'), null);
});
test('a host that shows a spot on its map turns coordinates in the words into a button, and a hosted clip keeps its own title under them', () => {
  const words = '37° 23′ 4.96″ N, 114° 33′ 14.51″ W';
  const clip = { ...records[0].payload, kind: 'video' as const, text: words, photos: null, video: { title: 'Water over Rainbow Canyon Road · Day 4', duration: 9, provider: 'hosted' as const, video_id: '1fc2eec5-fc82-4cf4-b805-287e93e02aa5' } };
  const picked: unknown[] = [];
  const html = renderToStaticMarkup(<DispatchView dispatch={clip} onOpenVideo={() => {}} onPickPlace={(place) => picked.push(place)} />).replaceAll('<!-- -->', '');
  assert.ok(html.includes(`<p class="live-entry__text"><button type="button" class="live-entry__inline-place" aria-label="${words}: show on the map">${words}</button></p>`));
  assert.ok(html.includes('<span class="live-clip__title">Water over Rainbow Canyon Road · Day 4</span>'));
  const plain = renderToStaticMarkup(<DispatchView dispatch={clip} onOpenVideo={() => {}} />);
  assert.ok(!plain.includes('live-entry__inline-place'));
  assert.ok(plain.includes(`<span class="live-clip__title">${words}</span>`));
  const update = renderToStaticMarkup(<DispatchView dispatch={{ ...records[0].payload, text: 'Water over the road at 37.38471, -114.55403 this morning.' }} onPickPlace={() => {}} />);
  assert.ok(update.includes('at <button type="button" class="live-entry__inline-place" aria-label="37.38471, -114.55403: show on the map">37.38471, -114.55403</button> this morning.'));
});
