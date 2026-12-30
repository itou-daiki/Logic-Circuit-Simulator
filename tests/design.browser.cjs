// 入力から出力をたどる実操作。Playwrightのブラウザは一度に1個だけ起動する。
const {test} = require('node:test');
const assert = require('node:assert/strict');
const engine = process.env.BROWSER || 'chromium';
let browser;
test.before(async () => {browser = await require('playwright')[engine].launch();});
test.after(async () => browser?.close());

async function start(t, width) {
    const p = await browser.newPage({viewport:{width,height:844},hasTouch:width<600});
    p.setDefaultTimeout(20000);
    const errors = [];
    p.on('pageerror',e=>errors.push(e.message));
    t.after(async () => {await p.close(); assert.deepEqual(errors,[]);});
    await p.goto(process.env.LESSON_URL || 'http://127.0.0.1:19043/');
    return p;
}

for (const width of [390,320]) {
    test('例を動かしても保存・編集履歴を汚さずに開始し、再開時に例を重ねない '+width,async t=>{
        const p = await start(t,width);
        assert.ok(await p.isVisible('#previewSwitch'));
        const board = await p.locator('#canvas').boundingBox();
        assert.ok(board.y+board.height<=844);
        await p.tap('#previewSwitch');
        assert.equal(await p.innerText('#exampleOutput'),'0');
        assert.equal(await p.innerText('#gateCount'),'0');
        assert.equal(await p.isDisabled('#undo'),true);
        assert.equal(await p.evaluate(()=>localStorage.getItem('logic-circuit.v1')),null);
        await p.tap('#tryNot');
        assert.equal(await p.innerText('#truthTableContent tr[aria-current]'),'1\t0');
        await p.reload();
        assert.equal(await p.isVisible('#previewSwitch'),false);
        assert.equal(await p.innerText('#truthTableContent tr[aria-current]'),'1\t0');
        assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),width);
    });
}

test('接続中の入力変更後も選択と案内が一致し、未接続の指定から同じピンを直せる',async t=>{
    const p = await start(t,1280);
    await p.selectOption('#templateSelect','half_adder');
    await p.click('#loadTemplate');
    await p.click('#editWires');
    await p.selectOption('#wireTarget',{label:'AND1・上'});
    await p.click('#removeWire');
    await p.click('#connectMode');
    await p.locator('#canvas').click({position:{x:130,y:145}});
    await p.locator('#inputControls button').first().click();
    assert.doesNotMatch(await p.innerText('#modeIndicator'),/入力1から/);
    assert.equal(await p.isVisible('#truthTableContent table'),false);
    await p.locator('#missingPins button').first().press('Enter');
    assert.equal(await p.inputValue('#wireTarget'),'3:0');
    await p.keyboard.press('Escape');
    assert.equal(await p.innerText('#connectionCount'),'8');
    await p.click('#missingPins button');
    await p.selectOption('#wireSource',{label:'入力1'});
    await p.click('#applyWire');
    assert.equal(await p.innerText('#connectionCount'),'9');
    assert.ok(!await p.isVisible('#missingPins button'));
});

for (const width of [1280,390,320]) {
    test('表の出力から経路を切り替え、未接続と予想中に選択を残さない '+width,async t=>{
        const p = await start(t,width);
        await p.selectOption('#templateSelect','half_adder');
        await p.click('#loadTemplate');
        const table = p.locator('#truthTableContent');
        const output = table.locator('th button');
        assert.equal(await output.count(),2);
        await output.nth(1).press('Enter');
        assert.equal(await output.nth(1).getAttribute('aria-pressed'),'true');
        assert.match(await p.innerText('#routeLabel'),/出力2/);
        assert.equal(await p.isDisabled('#redo'),true);
        await table.locator('tbody tr').last().click();
        assert.equal(await p.innerText('tr[aria-current]'),'1\t1\t0\t1');
        assert.equal(await table.locator('.traced').count(),5);
        await output.first().click();
        assert.match(await p.innerText('#routeLabel'),/出力1/);
        await p.click('#predict');
        assert.equal(await output.count(),0);
        assert.equal(await p.isVisible('#routeLabel'),false);
        await p.click('#endPrediction');
        await p.click('#editWires');
        await p.selectOption('#wireTarget',{label:'出力1'});
        await p.click('#removeWire');
        assert.equal(await p.isVisible('#routeLabel'),false);
        assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),width);
    });
}
