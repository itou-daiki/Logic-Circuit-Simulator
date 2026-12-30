// Start a static server on 127.0.0.1:19043 and run this script with Playwright installed.
const engine = process.env.BROWSER || 'chromium';
const browserType = require('playwright')[engine];
const assert = require('node:assert/strict');

async function run() {
    const browser = await browserType.launch();
    const errors = [];
    try {
        for (const width of [1280, 390]) {
            const page = await browser.newPage({ viewport: { width, height: 860 },
                hasTouch: width === 390, colorScheme: width === 390 ? 'dark' : 'light' });
            page.on('dialog', dialog => dialog.accept());
            page.on('pageerror', error => errors.push(error.message));
            await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1'
                ? route.continue() : route.abort());
            page.setDefaultTimeout(20000);
            await page.clock.install({time:new Date('2025-01-01T00:00:00Z')});
            await page.goto(process.env.LESSON_URL || 'http://127.0.0.1:19043/');
            const shot = async name => {
                if (process.env.SCREEN_DIR) await page.screenshot({path: process.env.SCREEN_DIR + '/logic-' + name + width + '.png'});
                assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
            };
            const click = id => page.locator('#' + id).click();
            const count = async (kind, number) => assert.equal(await page.locator('#' + kind + 'Count').innerText(), String(number));
            const canvas = page.locator('#canvas');
            const point = async (x,y) => {
                const options = {position: {x,y}};
                if (width === 390) await canvas.tap(options);
                else await canvas.click(options);
            };
            const add = async (gate,x,y) => {
                await page.locator('[data-gate="' + gate + '"]').click();
                await point(x,y);
            };
            const wire = async (x,y,endX,endY) => {
                await point(x,y);
                await point(endX,endY);
            };
            await shot('home');
            await add('INPUT',60,75);
            await add('INPUT',60,205);
            await add('AND',174,140);
            await add('OUTPUT',290,140);
            await count('gate',4);
            await click('connectMode');
            await wire(100,75,100,205);
            await count('connection',0);
            await wire(100,75,134,130);
            await wire(100,205,134,150);
            await wire(214,140,250,140);
            await count('connection',3);
            await page.waitForTimeout(220);
            const rows = () => page.locator('#truthTableContent tr:has(td)').evaluateAll(
                all => all.map(row => [...row.cells].map(cell => cell.textContent).join('')));
            assert.deepEqual(await rows(), ['000','010','100','111']);
            await click('deleteMode');
            await point(232,140);
            await count('connection',2);
            assert.deepEqual(await rows(), []);
            await click('undo');
            await count('connection',3);
            await click('dragMode');
            const current = () => page.locator('#truthTableContent tr[aria-current=true]').innerText();
            assert.equal(await current(), '0\t0\t0');
            await point(60,75);
            assert.equal(await current(), '1\t0\t0');
            await point(60,205);
            assert.equal(await current(), '1\t1\t1');
            if (width === 1280) {
                const box = await canvas.boundingBox();
                await page.mouse.move(box.x+60,box.y+75);
                await page.mouse.down();
                await page.mouse.move(box.x+70,box.y+98,{steps:5});
                await page.mouse.up();
                assert.equal(await current(), '1\t1\t1');
                await click('undo');
            }
            await shot('wired');
            await click('simulate');
            await page.locator('#simulationDetails').waitFor();
            await click('stepForward');
            assert.match(await page.locator('#currentStepInfo').innerText(), /1 *\//);
            await shot('step');
            await click('stepBackward');
            assert.match(await page.locator('#currentStepInfo').innerText(), /0 *\//);
            // 実時間の負荷で2段目まで進まないよう、1段ずつブラウザの時計を進める。
            await page.clock.pauseAt(new Date('2025-01-01T01:00:00Z'));
            await click('autoStep');
            await page.clock.runFor(900);
            assert.match(await page.locator('#currentStepInfo').innerText(), /0 *\//);
            await page.clock.runFor(800);
            assert.match(await page.locator('#currentStepInfo').innerText(), /1 *\//);
            await click('pauseAuto');
            await page.clock.runFor(1000);
            assert.match(await page.locator('#currentStepInfo').innerText(), /1 *\//);
            await page.clock.resume();
            await click('resetSim');
            await page.reload();
            await count('gate',4);
            await count('connection',3);
            assert.equal(await current(), '1\t1\t1');
            await click('deleteMode');
            await point(174,140);
            await count('gate',3);
            await count('connection',0);
            await click('clearAll');
            await page.reload();
            await count('gate',0);
            await count('connection',0);
            const select = page.getByLabel('テンプレート', {exact:true});
            await click('tryNot');
            await count('gate',3);
            assert.deepEqual(await rows(), ['01','10']);
            assert.equal(await current(), '0\t1');
            assert.equal(await page.locator('#tryNot').isVisible(), false);
            await point(53,127);
            assert.equal(await current(), '1\t0');
            await page.keyboard.press('Control+z');
            assert.equal(await current(), '0\t1');
            await page.keyboard.press('Control+Shift+z');
            await count('gate',3);
            assert.equal(await current(), '1\t0');
            await click('undo');
            await click('redo');
            assert.equal(await current(), '1\t0');
            assert.equal(await page.locator('#redo').isDisabled(), true);
            await shot('not');
            await click('clearAll');
            await select.selectOption('half_adder');
            await click('loadTemplate');
            assert.deepEqual(await rows(), ['0000','0110','1010','1101']);
            assert.deepEqual(await page.locator('#signalSummary b').allTextContents(), ['0, 0', '0, 0']);
            if (width === 390) {
                await shot('fit');
                assert.equal(await page.locator('.canvas-container').evaluate(e => e.scrollWidth - e.clientWidth),0);
            }
            await click('zoomIn');
            await click('zoomReset');
            await click('zoomFit');
            await shot('adder');
            assert.equal(await page.locator('.canvas-container').evaluate(e => e.scrollWidth - e.clientWidth),0);
            const saved = page.waitForEvent('download');
            await click('saveCircuit');
            const download = await saved;
            await click('clearAll');
            const restore = page.waitForEvent('filechooser');
            await click('loadCircuit');
            await (await restore).setFiles(await download.path());
            await page.locator('#gateCount').filter({hasText:'8'}).waitFor();
            assert.deepEqual(await rows(), ['0000','0110','1010','1101']);
            const file = page.waitForEvent('filechooser');
            await click('loadCircuit');
            await (await file).setFiles({name:'invalid.json', mimeType:'application/json',
                buffer:Buffer.from('{"gates":[{"type":"UNKNOWN"}],"connections":[]}')});
            await page.locator('#modeIndicator').filter({hasText:/読み込めません/}).waitFor();
            await count('gate',8);
            await select.selectOption('sr_latch');
            await click('loadTemplate');
            await page.locator('#inputControls button').nth(1).click();
            await page.locator('#inputControls button').nth(1).click();
            assert.match(await page.locator('#truthTableContent').innerText(), /出力1\s+1/);
            await page.reload();
            assert.match(await page.locator('#truthTableContent').innerText(), /出力1\s+1/);
            if (width === 1280) {
                await click('deleteMode');
                await point(451,292);
                await count('connection',7);
                await click('undo');
                await count('connection',8);
                assert.match(await page.locator('#truthTableContent').innerText(), /出力1\s+1/);
            }
            await click('showHelp');
            await page.keyboard.press('Escape');
            await page.locator('#helpModal').waitFor({state:'hidden'});
            await click('toggleEducationPanel');
            await shot('guide');
            await page.close();
            console.log('PASS ' + width);
        }
        assert.deepEqual(errors,[]);
    } finally { await browser.close(); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
