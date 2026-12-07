// Renders web/src/changelog.json into the changelog page and CHANGELOG.md
// (docs/design/handoff-changelog.md). The JSON is the only place release notes are written.
import fs from 'node:fs';

const MONTHS = ['Jan.', 'Feb.', 'Mar.', 'Apr.', 'May', 'Jun.', 'Jul.', 'Aug.', 'Sep.', 'Oct.', 'Nov.', 'Dec.'];
// Group order on the page (user, 2026-12-07: New first).
const GROUPS = [['new', 'New'], ['improved', 'Improved'], ['changed', 'Changed'], ['fixed', 'Fixed']];

// A version lists either topic sections ([{title, entries}], user 2026-12-07) or the New/Improved/Changed/Fixed groups.
function sections(v) {
    if (v.sections) return v.sections.filter(x => x.entries?.length).map(x => [x.title, x.entries]);
    return GROUPS.filter(([key]) => v[key]?.length).map(([key, label]) => [label, v[key]]);
}

export function readChangelog(file) { return JSON.parse(fs.readFileSync(file, 'utf8')); }

function date(iso) {
    if (!iso) return 'unreleased';
    const [y, m, d] = iso.split('-').map(Number);
    return `${y}, ${MONTHS[m - 1]} ${d}`;
}
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function changelogHtml(data, icon = 'favicon.svg') {
    const versions = data.versions.map((v, i) => {
        const groups = sections(v).map(([label, entries]) =>
            `<h3>${esc(label)}</h3><ul>${entries.map(e => `<li>${esc(e)}</li>`).join('')}</ul>`).join('');
        const summary = v.summary ? `<p class="summary">${esc(v.summary)}</p>` : '';
        return `<details id="${esc(v.version)}"${i === 0 ? ' open' : ''}><summary>${esc(v.version)} - ${esc(v.name)}&nbsp; (${date(v.date)})</summary>${summary}${groups}</details>`;
    }).join('\n');
    return `<!doctype html>
<html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>ChippedBox Changelog</title><meta name="description" content="ChippedBox is a tool focused on creating chiptune."><meta property="og:type" content="website"><meta property="og:title" content="ChippedBox Patch Notes"><meta property="og:description" content="ChippedBox is a tool focused on creating chiptune."><meta property="og:url" content="https://chippedbox.com/changelog.html"><meta property="og:image" content="https://chippedbox.com/icon_512.png"><meta property="og:image:width" content="512"><meta property="og:image:height" content="512"><meta name="theme-color" content="#ffffff"><link rel="icon" href="${icon}" type="image/svg+xml">
<style>
body{margin:0;background:#000;color:#fff;font:16px/24px Roboto,"Segoe UI",Arial,sans-serif}
main{width:min(700px,calc(100% - 32px));margin:56px auto 72px}
h1{margin:0;font-size:32px;line-height:40px;font-weight:700}
hr{margin:16px 0;border:0;border-top:2px solid #888}
p{margin:0}
p.summary{margin-top:6px}
details{margin-top:24px}
summary{list-style:none;cursor:pointer;color:#9988ff;font-weight:700}
summary::-webkit-details-marker{display:none}
summary::before{content:"\\25b8";display:inline-block;width:10px;font-size:10px;line-height:1}
details[open]>summary::before{content:"\\25be"}
summary:focus-visible{outline:2px solid #9988ff;outline-offset:2px}
h3{margin:6px 0 0;font-size:16px;line-height:24px;font-weight:700}
ul{margin:0;padding:0;list-style:none}
li{position:relative;margin-top:6px;padding-left:28px}
li::before{content:"\\2022";position:absolute;left:12px}
</style></head>
<body><main>
<h1>ChippedBox Changelog</h1><hr>
<p>Click a version to expand it.</p>
${versions}
</main>
<script>
function openFromHash(){var id=decodeURIComponent(location.hash.slice(1));var d=id&&document.getElementById(id);if(d&&d.tagName==="DETAILS"){d.open=true;d.scrollIntoView();}}
openFromHash();addEventListener("hashchange",openFromHash);
</script>
</body></html>
`;
}

export function changelogMarkdown(data) {
    const out = ['# Changelog', '', data.intro, ''];
    for (const v of data.versions) {
        out.push(`## ${v.version} - ${v.name} (${date(v.date)})`, '');
        if (v.summary) out.push(v.summary, '');
        for (const [label, entries] of sections(v)) out.push(`### ${label}`, ...entries.map(e => `- ${e}`), '');
    }
    return out.join('\n');
}
