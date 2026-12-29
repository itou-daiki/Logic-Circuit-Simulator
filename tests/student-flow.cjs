const { test } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { readFile } = require('node:fs/promises');

test('NOT回路の真理値表を保存', async t => {
    const base = process.env.LESSON_URL || 'http://127.0.0.1:19043/';
    const browser = await chromium.launch();
    const p = await browser.newPage({viewport:{width:390,height:844}});
    const errors = [];
    p.on('pageerror',error=>errors.push(error.message));
    t.after(async()=>{ await browser.close(); assert.deepEqual(errors,[]); });
    p.setDefaultTimeout(12000);
    await p.goto(base);
    async function download(selector) {
        const [file] = await Promise.all([p.waitForEvent('download'),p.click(selector)]);
        return readFile(await file.path(),'utf8');
    }
    await p.click('#tryNot');
    const csv=await download('#truthTableContent > button');
    const rows=csv.trim().split(/\r?\n/);
    assert.equal(rows.length,3);
    assert.equal(rows[0],'"入力1","出力1"');
    assert.equal(rows[1],'"0","1"');
    assert.equal(rows[2],'"1","0"');
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0);
});
