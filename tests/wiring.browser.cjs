// LESSON_URL で静的サーバーを指定。BROWSER=webkit でも同じシナリオを確認する。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const engine = process.env.BROWSER || 'chromium';
const { [engine]: browserType } = require('playwright');
const { readFile } = require('node:fs/promises');

const gate = (id, type, x, y = 100, outputValue = 0) => ({ id, type, x, y, outputValue });
const wire = (fromGateId, toGateId, toPin = 0) => ({ fromGateId, toGateId, fromPin:0, toPin });
const example = {
    gates:[gate(1,'INPUT',20,45), gate(2,'INPUT',20,145), gate(3,'AND',140), gate(4,'OUTPUT',410)],
    connections:[wire(3,4)]
};

let browser;
test.before(async () => { browser = await browserType.launch(); });
test.after(async () => { await browser?.close(); });

async function setup(t, width) {
    const errors = [];

    const p = await browser.newPage({viewport:{width, height:850}, hasTouch:width < 600,
        colorScheme:width < 600 ? 'dark' : 'light'});
    t.after(async () => { await p.close(); assert.deepEqual(errors, []); });
    p.setDefaultTimeout(20000);
    p.on('pageerror', e => errors.push(e.message));
    p.on('dialog', d => d.accept());
    await p.goto(process.env.LESSON_URL || 'http://127.0.0.1:19043/');
    const load = async data => {
        const ready = p.waitForEvent('filechooser');
        await p.click('#loadCircuit');
        await (await ready).setFiles({name:'test.json', mimeType:'application/json', buffer:Buffer.from(JSON.stringify(data))});
        await p.locator('#gateCount').filter({hasText:String(data.gates.length)}).waitFor();
    };
    const save = async () => {
        const file = p.waitForEvent('download');
        await p.click('#saveCircuit');
        return JSON.parse(await readFile(await (await file).path(),'utf8'));
    };
    const shot = async name => {
        assert.equal(await p.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
        if (process.env.SCREEN_DIR) await p.screenshot({path:process.env.SCREEN_DIR+'/'+engine+width+name+'.png'});
    };
    return {p, load, save, shot};
}

test('縮小時に近接する上下のピンを決めつけず、指定した枝だけ付け替えられる', async t => {
    const {p, load, save, shot} = await setup(t, 390);
    await load(example);
    const tap = (x,y) => p.locator('#canvas').tap({position:{x,y}});
    assert.equal(await p.innerText('#zoomReset'),'70%');
    await tap(70,53);
    await tap(98,92);
    assert.equal(await p.innerText('#connectionCount'),'1');
    for (const field of ['#wireSource','#wireTarget']) {
        assert.ok((await p.locator(field).boundingBox()).height >= 44);
    }
    await shot('choose');
    await p.selectOption('#wireTarget',{label:'AND・下'});
    await p.click('#applyWire');
    assert.deepEqual((await save()).connections,[wire(3,4), wire(1,3,1)]);
    assert.match(await p.innerText('#truthTableContent'), /AND・上/);
    await tap(70,123);
    await tap(98,84);
    await p.selectOption('#wireTarget',{label:'AND・上'});
    await p.click('#applyWire');
    assert.deepEqual(await p.locator('#truthTableContent tbody tr').allInnerTexts(),
        ['0\t0\t0','0\t1\t0','1\t0\t0','1\t1\t1']);
    await tap(70,123);
    await tap(98,98);
    await p.selectOption('#wireTarget',{label:'AND・下'});
    assert.equal(await p.innerText('#applyWire'),'付け替える');
    await p.keyboard.press('Escape');
    const original = [wire(3,4), wire(1,3,1), wire(2,3)];
    assert.deepEqual((await save()).connections, original);
    await p.click('#editWires');
    await p.selectOption('#wireSource',{label:'入力2'});
    await p.selectOption('#wireTarget',{label:'AND・下'});
    await shot('replace');
    await p.click('#applyWire');
    const replaced = [wire(3,4), wire(2,3,1), wire(2,3)];
    assert.deepEqual((await save()).connections, replaced);
    await p.click('#undo');
    assert.deepEqual((await save()).connections, original);
    await p.click('#redo');
    await p.reload();
    assert.deepEqual((await save()).connections, replaced);
});

for (const width of [1280,390]) {
    test('真理値表の行から二段のNOTを追い、両方の入力で途中の値と出力を照合 ' + width, async t => {
        const {p,shot} = await setup(t,width);
        await p.click('#tryNot');
        await p.click('#tryDoubleNot');
        const rows = p.locator('#truthTableContent tbody tr');
        assert.deepEqual(await rows.allInnerTexts(),['0\t0','1\t1']);
        for (const bit of [1,0]) {
            if (width === 390) await rows.nth(bit).tap();
            else await rows.nth(bit).getByRole('button').press('Enter');
            assert.equal(await rows.nth(bit).getAttribute('aria-current'),'true');
            assert.deepEqual(await p.locator('#signalSummary b').allTextContents(),[String(bit),String(bit)]);
            await p.click('#simulate');
            await p.click('#stepForward');
            const first = await p.innerText('#simulationSteps');
            assert.match(first, new RegExp('NOT1.*入力1.*'+bit+'.*反転.*→ '+(1-bit)));
            await p.click('#stepForward');
            assert.match(await p.innerText('#simulationSteps'),new RegExp('NOT2.*NOT1.*'+(1-bit)+'.*反転.*→ '+bit));
            await shot('not'+bit);
            await p.click('#stepBackward');
            assert.equal(await p.innerText('#simulationSteps'),first);
            await p.click('#stepForward');
            await p.click('#stepForward');
            assert.match(await p.innerText('#simulationSteps'),new RegExp('出力1.*NOT2.*→ '+bit));
        }
        await p.click('#undo');
        assert.equal(await rows.nth(1).getAttribute('aria-current'),'true');
        await p.reload();
        assert.equal(await rows.nth(1).getAttribute('aria-current'),'true');
    });
}

test('帰還部分を出力と区別し、再読込・取り消し後にも不安定な値を確定しない', async t => {
    const {p,load,shot} = await setup(t,1280);
    await load({
        gates:[gate(1,'INPUT',15,45,1), gate(2,'OR',145), gate(3,'NOT',280), gate(4,'OUTPUT',410)],
        connections:[wire(1,2),wire(2,3),wire(3,2,1),wire(3,4)]
    });
    const table = () => p.innerText('#truthTableContent');
    assert.match(await table(), /出力1\s+0/);
    await p.click('#inputControls button');
    for (const action of ['reload','undo']) {
        assert.match(await table(), /安定しません/);
        assert.match(await table(), /帰還部分　OR、NOT/);
        assert.match(await table(), /出力1\s+–/);
        assert.ok(await p.isDisabled('#simulate'));
        assert.equal(await p.locator('#truthTableContent table').count(),0);
        if (action === 'reload') await p.reload();
        else {
            await shot('cycle');
            await p.click('#inputControls button');
            assert.match(await table(), /出力1\s+0/);
            await p.click('#undo');
            assert.match(await table(), /安定しません/);
        }
    }
    await p.click('#editWires');
    await p.selectOption('#wireTarget',{label:'OR・下'});
    await p.click('#removeWire');
    assert.match(await table(), /未接続.*OR・下/);
    await p.click('#editWires');
    await p.selectOption('#wireSource',{label:'入力1'});
    await p.selectOption('#wireTarget',{label:'OR・下'});
    await p.click('#applyWire');
    assert.deepEqual(await p.locator('#truthTableContent tbody tr').allInnerTexts(), ['0\t1','1\t0']);
});

test('半加算器の4行を再現し、交差する線と指をずらした削除を確定しない', async t => {
    const {p, shot} = await setup(t,1280);
    await p.selectOption('#templateSelect','half_adder');
    await p.click('#loadTemplate');
    const rows = p.locator('#truthTableContent tbody tr');
    const expected = ['0000','0110','1010','1101'];
    for (const [index,bits] of expected.entries()) {
        await rows.nth(index).click();
        assert.equal((await p.innerText('#truthTableContent tr[aria-current]')).replaceAll('\t',''),bits);
        assert.deepEqual(await p.locator('#signalSummary b').allTextContents(),
            [bits[0]+', '+bits[1], bits[2]+', '+bits[3]]);
    }
    await rows.first().click();
    await p.click('#undo');
    assert.equal(await rows.last().getAttribute('aria-current'),'true');
    await p.click('#simulate');
    await p.click('#stepForward');
    assert.match(await p.innerText('#simulationSteps'),/AND1.*両方が1 → 1/);
    await p.click('#stepForward');
    assert.match(await p.innerText('#simulationSteps'),/出力2.*AND1.*→ 1/);
    await p.click('#stepForward');
    assert.match(await p.innerText('#simulationSteps'),/AND2.*0がある → 0/);
    await shot('adder');
    await p.click('#resetSim');
    await p.click('#deleteMode');
    const box = await p.locator('#canvas').boundingBox();
    await p.mouse.move(box.x+290,box.y+115);
    await p.mouse.down();
    await p.mouse.move(box.x+315,box.y+160);
    await p.mouse.up();
    assert.equal(await p.innerText('#gateCount'),'8');
    await p.locator('#canvas').click({position:{x:191,y:205}});
    assert.equal(await p.innerText('#connectionCount'),'9');
    assert.match(await p.innerText('#modeIndicator'),/配線を編集/);
});

for (const width of [1280,390]) {
    test('同じ最終出力でも1段目で異なる線を同じ入力で比べる ' + width, async t => {
        const {p,shot} = await setup(t,width);
        const open = async pattern => {
            await p.selectOption('#templateSelect','circuit_pattern_' + pattern);
            await p.click('#loadTemplate');
        };
        const rows = p.locator('#truthTableContent tbody tr');
        const active = () => p.innerText('#truthTableContent tr[aria-current]');
        await open('b');
        await rows.nth(2).getByRole('button').press('Enter');
        assert.equal(await active(),'1\t0\t0');
        await p.selectOption('#watchWire',{label:'1段目　AND2 → OR・下'});
        assert.equal(await active(),'1\t0\t0\t0');
        await p.click('#keepWire');
        await open('d');
        assert.deepEqual(await p.locator('#signalSummary b').allTextContents(), ['1, 0','0']);
        await p.selectOption('#watchWire',{label:'1段目　NOT2 → OR・下'});
        assert.deepEqual(await rows.allInnerTexts(), [
            '0\t0\t0\t1\t0','0\t1\t0\t0\t0','1\t0\t0\t1\t0','1\t1\t1\t0\t1'
        ]);
        assert.match(await p.innerText('#wireReference'),/AND2 → OR・下/);
        assert.match(await p.innerText('#wireReference'),/全4行で一致/);
        assert.match(await p.innerText('#wireReference'),/途中は3行で異なります/);
        assert.equal(await active(),'1\t0\t0\t1\t0');
        await p.locator('.workbench').evaluate(el => el.scrollIntoView({block:'start'}));
        await shot('compareBoard');
        await p.locator('#dynamicTruthTable').scrollIntoViewIfNeeded();
        await shot('compareRows');
        await rows.last().click();
        assert.equal(await active(),'1\t1\t1\t0\t1');
        await p.click('#undo');
        assert.equal(await active(),'1\t0\t0\t1\t0');
        await p.click('#dropWire');
        assert.equal(await active(),'1\t0\t1\t0');
        await p.reload();
        assert.equal(await active(),'1\t0\t0');
        assert.equal(await p.isVisible('#wireReference'),false);
    });
}

test('ANDからNOTへの信号と表を再計算し、外したときに以前の値を残さない', async t => {
    const {p,shot} = await setup(t,390);
    const table = () => p.locator('#truthTableContent tbody tr').allInnerTexts();
    const active = () => p.innerText('#truthTableContent tr[aria-current]');
    const choose = () => p.selectOption('#watchWire',{label:'1段目　AND → NOT'});
    const csv = async () => {
        const download = p.waitForEvent('download');
        await p.click('#truthTableContent > button');
        return (await readFile(await (await download).path(),'utf8')).trim().split('\r\n');
    };
    const rewire = async from => {
        await p.click('#editWires');
        await p.selectOption('#wireTarget',{label:'AND・下'});
        if (from) await p.selectOption('#wireSource',{label:from});
        await p.click(from ? '#applyWire' : '#removeWire');
    };
    const checkEmpty = async () => {
        assert.deepEqual(await table(),[]);
        assert.match(await p.innerText('#truthTableContent'),/未接続.*AND・下/);
        for (const id of ['signalSummary','simulationSteps','currentStepInfo','referenceName','outputMatch']) {
            assert.equal(await p.textContent('#'+id),'');
        }
        assert.equal(await p.isVisible('#wireWatch'),false);
        assert.equal(await p.locator('#truthTableContent > button').count(),0);
        assert.ok(await p.isDisabled('#simulate'));
    };
    await p.selectOption('#templateSelect','circuit_pattern_c');
    await p.click('#loadTemplate');
    await choose();
    const expected = ['0\t0\t0\t1','0\t1\t0\t1','1\t0\t0\t1','1\t1\t1\t0'];
    assert.deepEqual(await table(),expected);
    for (const i of [3,2]) {
        await p.locator('#truthTableContent tbody tr').nth(i).tap();
        assert.equal(await active(),expected[i]);
        await p.click('#simulate');
        await p.click('#stepForward');
        assert.match(await p.innerText('#simulationSteps'),new RegExp('AND.*→ '+(i-2)));
        await p.click('#stepForward');
        assert.match(await p.innerText('#simulationSteps'),new RegExp('NOT.*反転 → '+(3-i)));
    }
    await rewire();
    await checkEmpty();
    await rewire('入力1');
    assert.equal(await active(),'1\t0\t1\t0');
    assert.equal(await p.locator('#watchWire option:checked').innerText(),'1段目　AND → NOT');
    assert.deepEqual(await table(), ['0\t0\t0\t1','0\t1\t0\t1','1\t0\t1\t0','1\t1\t1\t0']);
    assert.equal((await csv())[3],'"1","0","1","0"');
    await p.click('#undo');
    await checkEmpty();
    await p.click('#undo');
    assert.deepEqual(await table(),expected);
    await p.click('#toggleSignalDisplay');
    assert.equal(await active(),'1\t0\t1');
    assert.equal(await p.isVisible('#wireWatch'),false);
    await p.click('#toggleSignalDisplay');
    assert.equal(await active(),expected[2]);
    const lines = await csv();
    assert.equal(lines[0],'"入力1","入力2","1段目　AND → NOT","出力1"');
    assert.equal(lines[3],'"1","0","0","1"');
    await p.locator('#dynamicTruthTable').scrollIntoViewIfNeeded();
    await shot('reconnected');
    await p.click('#redo');
    await checkEmpty();
    await p.reload();
    await checkEmpty();
    await rewire('入力2');
    await choose();
    assert.deepEqual(await table(),expected);
});

test('自作の2通りのNORを比較し、比較待ち・別の出力・比較できない回路を区別する', async t => {
    const {p,load,shot} = await setup(t,320);
    const inputs = [gate(8,'INPUT',15,30),gate(2,'INPUT',15,140)];
    await load({
        gates:[...inputs,gate(12,'OR',140),gate(3,'NOT',280),gate(4,'OUTPUT',410)],
        connections:[wire(12,3),wire(8,12),wire(2,12,1),wire(3,4)]
    });
    await p.selectOption('#watchWire',{label:'1段目　OR → NOT'});
    await p.click('#keepWire');
    assert.doesNotMatch(await p.innerText('#wireReference'),/一致/);
    await load({
        gates:[...inputs,gate(3,'AND',280),gate(12,'NOT',140,30),gate(6,'NOT',140,140),gate(4,'OUTPUT',410)],
        connections:[wire(3,4),wire(12,3),wire(8,12),wire(2,6),wire(6,3,1)]
    });
    await p.selectOption('#watchWire',{label:'1段目　NOT1 → AND・上'});
    assert.deepEqual(await p.locator('#truthTableContent tbody tr').allInnerTexts(),[
        '0\t0\t0\t1\t1','0\t1\t1\t1\t0','1\t0\t1\t0\t0','1\t1\t1\t0\t0'
    ]);
    assert.match(await p.innerText('#wireReference'),/全4行で一致/);
    assert.ok((await p.locator('#watchWire').boundingBox()).height >= 44);
    await p.locator('#dynamicTruthTable').scrollIntoViewIfNeeded();
    await shot('nor');
    await p.selectOption('#templateSelect','circuit_pattern_c');
    await p.click('#loadTemplate');
    await p.selectOption('#watchWire',{label:'1段目　AND → NOT'});
    assert.match(await p.innerText('#wireReference'),/最終出力は4行中2行で異なります/);
    const downloaded = p.waitForEvent('download');
    await p.click('#truthTableContent > button');
    const csv = await readFile(await (await downloaded).path(),'utf8');
    assert.match(csv, /"比較元 1段目　OR → NOT","1段目　AND → NOT","出力1"/);
    await p.selectOption('#templateSelect','first_not');
    await p.click('#loadTemplate');
    assert.equal(await p.isVisible('#wireReference'),false);
    assert.deepEqual(await p.locator('#truthTableContent tbody tr').allInnerTexts(), ['0\t1','1\t0']);
});
