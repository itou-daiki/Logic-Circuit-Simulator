// 空の盤面からの作業。外から読み込むデータもこの試験で作った回路のみ。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const engine = process.env.BROWSER || 'chromium';
let browser;
test.before(async () => { browser = await require('playwright')[engine].launch(); });
test.after(async () => browser?.close());

async function start(t, width) {
    const p = await browser.newPage({viewport:{width,height:880}, hasTouch:width < 600,
        colorScheme:width < 600 ? 'dark' : 'light'});
    p.setDefaultTimeout(20000);
    const errors = [];
    p.on('pageerror', e => errors.push(e.message));
    p.on('dialog', d => d.accept());
    t.after(async () => { await p.close(); assert.deepEqual(errors,[]); });
    await p.goto(process.env.LESSON_URL || 'http://127.0.0.1:19043/');
    const canvas = p.locator('#canvas');
    const point = (x,y) => canvas[width < 600 ? 'tap' : 'click']({position:{x,y}});
    const add = async (...parts) => {
        for (const [type,x,y] of parts) {
            await p.click('[data-gate='+type+']');
            await point(x,y);
        }
    };
    const wire = async (from,to,action='applyWire') => {
        await p.click('#editWires');
        if (from) await p.selectOption('#wireSource',{label:from});
        await p.selectOption('#wireTarget',{label:to});
        await p.click('#'+action);
    };
    const shot = async (name,area='.toolbar') => {
        await p.locator(area).evaluate(e => e.scrollIntoView());
        assert.equal(await p.evaluate(() => document.documentElement.scrollWidth-innerWidth),0);
        if (process.env.SCREEN_DIR) await p.screenshot({path:process.env.SCREEN_DIR+'/'+engine+width+name+'.png'});
    };
    const download = async selector => {
        const ready = p.waitForEvent('download');
        await p.click(selector);
        return readFile(await (await ready).path(),'utf8');
    };
    const rows = p.locator('#truthTableContent tbody tr');
    return {p,add,wire,point,shot,download,rows};
}

async function lamp(t) {
    const tools = await start(t,390);
    await tools.add(['INPUT',55,65],['INPUT',55,220],['AND',175,145],['OUTPUT',291,145]);
    await tools.wire('入力1','AND・上');
    await tools.wire('入力1','AND・下');
    return tools;
}

test('接続元のピンは部品の削除と区別し、分岐の片方だけを外せる', async t => {
    const {p,point,wire,shot} = await lamp(t);
    await wire('AND','出力1');
    await p.click('#deleteMode');
    await point(95,65);
    assert.equal(await p.innerText('#gateCount'),'4');
    assert.deepEqual(await p.locator('#wireTarget option:not([value=""])').allTextContents(),['AND・上','AND・下']);
    await p.keyboard.press('Escape');
    assert.equal(await p.innerText('#connectionCount'),'3');
    await p.click('#deleteMode');
    await point(95,65);
    await p.selectOption('#wireTarget',{label:'AND・下'});
    await shot('branch');
    await p.click('#removeWire');
    assert.match(await p.innerText('#truthTableContent'),/未接続　AND・下/);
    await p.click('#undo');
    await p.click('[data-gate=OR]');
    await point(95,65);
    assert.equal(await p.getAttribute('[data-gate=OR]','aria-pressed'),'true');
    assert.equal(await p.innerText('#connectionCount'),'3');
});

test('キーボードだけで部品を置き、上下のピンを選択して訂正・移動・削除を取り消す', async t => {
    const {p,rows,shot} = await start(t,360);
    const press = key => p.keyboard.press(key);
    const tab = async selector => {
        for (let i=0;i<65;i++) {
            if (await p.locator(selector+':focus').count()) return;
            await press(engine === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab');
        }
        assert.fail('Tabで到達できません '+selector);
    };
    for (const type of ['INPUT','INPUT','OR','OUTPUT']) {
        await tab('[data-gate='+type+']');
        await press('Enter');
    }
    assert.equal(await p.innerText('#gateCount'),'4');
    const connect = async (source,target) => {
        await tab('#editWires');
        await press('Enter');
        for (let i=0;i<source;i++) await press('ArrowDown');
        await press(engine === 'webkit' && process.platform === 'darwin' ? 'Alt+Tab' : 'Tab');
        for (let i=0;i<target;i++) await press('ArrowDown');
        await tab('#applyWire');
        await press('Enter');
    };
    await connect(1,1);
    await connect(1,2);
    await connect(3,3);
    assert.equal(await rows.nth(1).innerText(),'0\t1\t0');
    await connect(2,2);
    assert.equal(await rows.nth(1).innerText(),'0\t1\t1');
    await press('Control+z');
    assert.equal(await rows.nth(1).innerText(),'0\t1\t0');
    await press('Control+Shift+z');
    await tab('.canvas-container');
    await press('ArrowRight');
    await press('Shift+ArrowDown');
    await shot('keys','.workbench .board-heading');
    await press('Delete');
    assert.equal(await p.innerText('#gateCount'),'3');
    await press('Control+z');
    assert.equal(await p.innerText('#gateCount'),'4');
    assert.deepEqual(await rows.allInnerTexts(),['0\t0\t0','0\t1\t1','1\t0\t1','1\t1\t1']);
});

async function adder(t) {
    const tools = await start(t,1280);
    const {p,add,wire,rows} = tools;
    await add(['INPUT',60,100],['INPUT',60,260],['AND',220,260],['OR',220,100],
        ['NOT',380,205],['AND',535,115],['OUTPUT',720,115],['OUTPUT',720,260]);
    for (const pair of [['入力1','AND1・上'],['入力1','OR・上'],['入力2','OR・下'],['入力2','AND1・下'],
        ['AND1','NOT'],['AND1','出力2'],['OR','AND2・上'],['NOT','AND2・下'],['AND2','出力1']]) await wire(...pair);
    assert.deepEqual(await rows.allInnerTexts(),['0\t0\t0\t0','0\t1\t1\t0','1\t0\t1\t0','1\t1\t0\t1']);
    await p.selectOption('#watchWire',{label:'1段目　AND1 → 出力2'});
    await rows.last().click();
    return tools;
}

test('入力の取り消しで後から選んだ枝を変えない。ファイルでも両端と出力順を復元する', async t => {
    const {p,rows,download} = await adder(t);
    const selected = () => p.innerText('#watchWire option:checked');
    const target = '2段目　NOT → AND2・下';
    await p.selectOption('#watchWire',{label:target});
    await p.click('#undo');
    assert.equal(await selected(),target);
    await p.click('#redo');
    assert.equal(await selected(),target);
    const saved = await download('#saveCircuit');
    await p.click('#clearAll');
    const picker = p.waitForEvent('filechooser');
    await p.click('#loadCircuit');
    await (await picker).setFiles({name:'adder.json',mimeType:'application/json',buffer:Buffer.from(saved)});
    await rows.last().waitFor();
    assert.equal(await selected(),target);
    assert.equal(await p.innerText('tr[aria-current]'),'1\t1\t0\t0\t1');
    await p.selectOption('#watchWire','');
    await p.click('#undo');
    await p.click('#redo');
    assert.equal(await selected(),'配線を選択');
});

test('移動したNOTを迂回した桁上がり線を選択でき、拡大中の印刷も両出力を含む', async t => {
    const {p,point,shot,rows} = await adder(t);
    const box = await p.locator('#canvas').boundingBox();
    await p.mouse.move(box.x+380,box.y+205);
    await p.mouse.down();
    await p.mouse.move(box.x+380,box.y+260,{steps:6});
    await p.mouse.up();
    await shot('route');
    await p.click('#deleteMode');
    await point(460,260);
    assert.equal(await p.innerText('#connectionCount'),'9');
    await p.click('#dragMode');
    for (let i=0;i<3;i++) await p.click('#zoomIn');
    await p.click('#simulate');
    await p.click('#stepForward');
    await p.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
    await p.emulateMedia({media:'print'});
    await shot('print','body');
    assert.equal(await p.isVisible('.toolbar'),false);
    assert.match(await p.innerText('#printWire'),/AND1 → 出力2/);
    const bounds = await p.locator('#printCanvas').boundingBox();
    assert.ok(bounds.width > 400 && bounds.x+bounds.width<=1280);
    await p.emulateMedia({media:'screen'});
    await p.evaluate(() => window.dispatchEvent(new Event('afterprint')));
    assert.equal(await p.innerText('#zoomReset'),'130%');
    assert.match(await p.innerText('#currentStepInfo'),/1 *\//);
    assert.equal(await rows.last().innerText(),'1\t1\t1\t0\t1');
});

test('暗くて人がいるときだけ点灯。完成前の予想と違う入力を追い、直して再照合する', async t => {
    const {p,wire,shot,rows,download} = await lamp(t);
    assert.ok(await p.isVisible('#predict'));
    await p.click('#predict');
    for (const [i,bit] of [0,0,0,1].entries()) {
        const pick = rows.nth(i).locator('.guess');
        await pick.tap();
        if (bit) await pick.tap();
    }
    assert.ok(await p.isDisabled('#predict'));
    await wire('AND','出力1');
    await shot('forecast','#dynamicTruthTable');
    assert.equal(await p.isVisible('#signalSummary'),false);
    assert.equal(await p.isEnabled('#simulate'),false);
    assert.equal(await p.locator('.output').count(),0);
    await p.click('#predict');
    const differences = p.locator('td.mismatch');
    assert.equal(await differences.count(),1);
    assert.equal(await rows.nth(2).locator('.mismatch').textContent(),'予想01');
    await shot('mismatch','#dynamicTruthTable');
    await p.click('#traceDifference');
    assert.equal(await rows.nth(2).getAttribute('aria-current'),'true');
    await p.click('#stepForward');
    assert.match(await p.innerText('#simulationSteps'),/入力1.*入力1.*→ 1/);
    await wire('入力2','AND・下','cancelWire');
    assert.equal(await differences.count(),1);
    await wire(null,'AND・下','removeWire');
    assert.equal(await rows.count(),0);
    assert.equal(await p.innerText('#predictionResult'),'');
    await wire('入力2','AND・下');
    assert.match(await p.innerText('#predictionResult'),/4.*一致/);
    await p.click('#undo');
    assert.equal(await rows.count(),0);
    await p.click('#undo');
    assert.equal(await differences.count(),1);
    await wire('入力2','AND・下');
    assert.equal(await differences.count(),0);
    const csv = await download('#truthTableContent > button');
    assert.match(csv,/"予想 出力1","出力1"/);
    assert.match(csv,/"1","0","0","0"/);
    await shot('corrected','#dynamicTruthTable');
    await p.reload();
    assert.equal(await p.innerText('#predictionResult'),'');
    assert.equal(await rows.nth(2).innerText(),'1\t0\t0');
});

test('半加算器で和と桁上がりの予想を独立に検証し、空欄は比較に含めない', async t => {
    const {p,rows,shot,download} = await adder(t);
    assert.ok(await p.isVisible('#predict'));
    await p.click('#predict');
    const guesses = rows.last().locator('.guess');
    await guesses.nth(0).press('0');
    await guesses.nth(1).press('0');
    await p.click('#predict');
    assert.equal(await p.locator('td.mismatch').count(),1);
    assert.match(await p.innerText('#traceDifference'),/出力2/);
    assert.equal(await p.locator('td.mismatch').textContent(),'予想01');
    await shot('carry');
    await p.click('#predict');
    await guesses.nth(1).press('1');
    await p.click('#predict');
    assert.match(await p.innerText('#predictionResult'),/2.*一致/);
    assert.match(await download('#truthTableContent > button'),/"1","1","1","0","0","1","1"/);
    await p.click('#endPrediction');
    assert.equal(await rows.last().innerText(),'1\t1\t1\t0\t1');
});

test('全加算器とデコーダで分岐が他の部品を横切らず、全出力が一致する', async t => {
    const {p,rows,shot} = await start(t,1280);
    for (const name of ['full_adder','decoder2to4']) {
        await p.selectOption('#templateSelect',name);
        await p.click('#loadTemplate');
        const expected = [];
        const adder = name === 'full_adder';
        for (let i=0;i<(adder ? 8 : 4);i++) {
            const bits = i.toString(2).padStart(adder ? 3 : 2,'0').split('').map(Number);
            const sum = bits.reduce((a,b) => a+b,0);
            const outputs = adder ? [sum%2,Math.floor(sum/2)] : [0,1,2,3].map(j => Number(i===j));
            expected.push([...bits,...outputs].join('\t'));
        }
        assert.deepEqual(await rows.allInnerTexts(),expected);
        await rows.nth(2).click();
        await shot(name);
        assert.ok(await p.locator('#truthTableContent').evaluate(el => el.scrollWidth <= el.clientWidth));
        // 描画・削除で共有するパスを部品内部で走査する。ピンのある両端は除外。
        const blocked = await p.evaluate(() => {
            const hits = [];
            ctx.save();
            ctx.resetTransform();
            ctx.lineWidth = 7;
            for (const wire of circuit.connections) {
                const {curve} = wirePath(wire);
                for (const gate of circuit.gates) {
                    if ([wire.fromGateId,wire.toGateId].includes(gate.id)) continue;
                    scan: for (let y=3; y<gateHeight; y+=5) {
                        for (let x=3; x<gateWidth; x+=5) {
                            if (ctx.isPointInStroke(curve,gate.x+x,gate.y+y)) {
                                hits.push([wire.fromGateId,wire.toGateId,gate.id]);
                                break scan;
                            }
                        }
                    }
                }
            }
            ctx.restore();
            return hits;
        });
        assert.deepEqual(blocked,[]);
    }
});
