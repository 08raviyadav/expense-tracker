'use strict';
const test = require('node:test');
const assert = require('node:assert');
const {compute, cycleSummary, carryFixedForNewCycle, newCyclePrefill, categoryStats, accountBalances, eventStats, monthlySeries, dailySeries, prepaidUntil, udharoOutstanding, searchTransactions, migrateState, adToBs, bsToAd, endOfBsMonth, addDays, toNpr} = require('../app.js');

function demoCycle(today){
  const spends=[420,350,380,300,410,340,360];
  return {id:'x',start:addDays(today,-7),end:addDays(today,22),initial:20000,closedAt:null,demo:true,
    fixed:[{id:'a',name:'Hostel',amount:9500,paid:true},{id:'b',name:'Internet',amount:500,paid:false},{id:'c',name:'Form',amount:1000,paid:false}],
    entries:spends.map((amt,i)=>({id:'e'+i,kind:'daily',label:'Khaja',amount:amt,date:addDays(today,-7+i)}))};
}
const TODAY='2026-12-06';

test('worked example: today limit is exactly Rs 280', ()=>{
  const c=compute(demoCycle(TODAY),TODAY);
  assert.strictEqual(c.poolLeft,6440); assert.strictEqual(c.daysLeft,23);
  assert.strictEqual(c.todayLimit,280); assert.strictEqual(c.remainingToday,280);
});
test('spending part of limit drops remaining, limit unchanged', ()=>{
  const cy=demoCycle(TODAY);
  cy.entries.push({id:'t',kind:'daily',label:'Chiya',amount:100,date:TODAY});
  const c=compute(cy,TODAY);
  assert.strictEqual(c.todayLimit,280); assert.strictEqual(c.remainingToday,180);
});
test('extra money mid-cycle raises limit same day', ()=>{
  const cy=demoCycle(TODAY);
  cy.entries.push({id:'x',kind:'extra_in',label:'Ghar',amount:2300,date:TODAY});
  assert.strictEqual(compute(cy,TODAY).todayLimit,380);
});
test('fixed paid toggle does not change pool; amount edit does', ()=>{
  const cy=demoCycle(TODAY);
  const before=compute(cy,TODAY).poolLeft;
  cy.fixed[1].paid=true;
  assert.strictEqual(compute(cy,TODAY).poolLeft,before);
  cy.fixed[1].amount=1500;
  assert.strictEqual(compute(cy,TODAY).poolLeft,before-1000);
});
test('overspend whole pool today: limit stays, remaining deeply negative', ()=>{
  const cy=demoCycle(TODAY);
  cy.entries.push({id:'big',kind:'daily',label:'Phone',amount:7000,date:TODAY});
  const c=compute(cy,TODAY);
  assert.strictEqual(c.todayLimit,280); assert.strictEqual(c.remainingToday,-6720);
});
test('pool exhausted before today: limit 0', ()=>{
  const cy=demoCycle(TODAY);
  cy.entries.push({id:'big',kind:'daily',label:'Phone',amount:7000,date:addDays(TODAY,-1)});
  const c=compute(cy,TODAY);
  assert.strictEqual(c.todayLimit,0); assert.strictEqual(c.remainingToday,0);
});
test('last day: limit equals pool left', ()=>{
  const cy=demoCycle(TODAY); cy.end=TODAY;
  const c=compute(cy,TODAY);
  assert.strictEqual(c.daysLeft,1); assert.strictEqual(c.todayLimit,c.poolLeft);
});
test('past end date: daysLeft floors at 1, pastEnd flagged', ()=>{
  const cy=demoCycle(TODAY); cy.end=addDays(TODAY,-3);
  const c=compute(cy,TODAY);
  assert.strictEqual(c.daysLeft,1); assert.strictEqual(c.pastEnd,true);
});
test('BS conversion anchors', ()=>{
  assert.deepStrictEqual(adToBs('2026-04-14'),{year:2083,month:1,day:1});
  assert.deepStrictEqual(adToBs('2026-12-06'),{year:2083,month:8,day:20}); // 20 Mangsir 2083
  assert.strictEqual(bsToAd(2083,9,1),'2026-12-16'); // 1 Poush 2083
  assert.strictEqual(bsToAd(2083,2,31),'2026-06-14'); // Jestha 2083 has 31 days
  assert.strictEqual(bsToAd(2083,2,32),null);
  assert.strictEqual(endOfBsMonth('2026-12-06'),'2026-12-15'); // Mangsir ends 29th
});
test('summary totals', ()=>{
  const s=cycleSummary(demoCycle(TODAY));
  assert.strictEqual(s.totalReceived,20000); assert.strictEqual(s.fixedTotal,11000);
  assert.strictEqual(s.dailySpent,2560); assert.strictEqual(s.baki,17440); // cash left incl. unspent category budgets
  assert.strictEqual(s.highestAmount,420);
});

test('INR converts at 1.6: Rs 500 Nepal + Rs 500 India = Rs 1,300', ()=>{
  assert.strictEqual(toNpr(500,'INR'),800);
  assert.strictEqual(toNpr(500,'NPR'),500);
  const cy=demoCycle(TODAY);
  cy.entries.push({id:'np',kind:'daily',label:'Nepal',amount:500,currency:'NPR',originalAmount:500,date:TODAY});
  cy.entries.push({id:'in',kind:'daily',label:'India',amount:toNpr(500,'INR'),currency:'INR',originalAmount:500,date:TODAY});
  assert.strictEqual(compute(cy,TODAY).spentToday,1300);
});

test('category budget: Internet Rs 1,000 budget, spent Rs 800, left Rs 200', ()=>{
  const cy=demoCycle(TODAY);
  cy.fixed=[{id:'net',name:'Internet',amount:1000}];
  cy.entries=[{id:'e1',kind:'daily',label:'Internet',amount:800,categoryId:'net',date:addDays(TODAY,-2)}];
  const [cat]=categoryStats(cy);
  assert.strictEqual(cat.budget,1000); assert.strictEqual(cat.spent,800); assert.strictEqual(cat.remaining,200);
  // Spending inside budget does not hit daily pool again.
  assert.strictEqual(compute(cy,TODAY).poolLeft,20000-1000);
  // Overspending the category eats the daily pool by the excess only.
  cy.entries.push({id:'e2',kind:'daily',label:'Internet',amount:400,categoryId:'net',date:TODAY});
  const c=compute(cy,TODAY);
  assert.strictEqual(categoryStats(cy)[0].remaining,-200);
  assert.strictEqual(c.poolLeft,20000-1200);
  assert.strictEqual(c.spentToday,200);
});

test('Phase 1A accounts: transfer changes balances, not spending', ()=>{
  const st={accounts:[{id:'bank',name:'Bank',openingBalance:10000},{id:'esewa',name:'eSewa',openingBalance:500},{id:'cash',name:'Cash',openingBalance:0}],
    cycles:[{entries:[{id:'e',kind:'daily',label:'Khaja',amount:150,accountId:'cash',date:TODAY}]}],
    transfers:[{id:'t1',fromAccountId:'bank',toAccountId:'esewa',amount:2000,date:TODAY},
               {id:'t2',fromAccountId:'bank',toAccountId:'cash',amount:1000,date:TODAY,label:'ATM'}],
    udharo:[]};
  const bal=accountBalances(st);
  assert.strictEqual(bal.bank,7000); assert.strictEqual(bal.esewa,2500); assert.strictEqual(bal.cash,850);
});
test('Phase 1A udharo partial repayment', ()=>{
  const u={id:'u',person:'Ram',direction:'lent',amount:5000,accountId:'cash',
    repayments:[{id:'r',amount:2000,accountId:'cash',date:TODAY}]};
  assert.strictEqual(udharoOutstanding(u),3000);
  const st={accounts:[{id:'cash',name:'Cash',openingBalance:10000}],cycles:[],transfers:[],udharo:[u]};
  assert.strictEqual(accountBalances(st).cash,7000);
});
test('Phase 1A search by merchant/category/account', ()=>{
  const st={accounts:[{id:'esewa',name:'eSewa',openingBalance:0}],
    cycles:[{fixed:[{id:'net',name:'Internet',amount:1000}],
      entries:[{id:'e',kind:'daily',label:'WorldLink',amount:800,categoryId:'net',accountId:'esewa',date:TODAY}]}],
    transfers:[],udharo:[]};
  assert.strictEqual(searchTransactions(st,'worldlink').length,1);
  assert.strictEqual(searchTransactions(st,'internet').length,1);
  assert.strictEqual(searchTransactions(st,'esewa').length,1);
  assert.strictEqual(searchTransactions(st,'gym').length,0);
});
test('Phase 1A v2 state migrates to v3 without losing cycles', ()=>{
  const v2={version:2,settings:{lang:'en',theme:'light'},presets:[],activeCycleId:'c1',
    cycles:[{id:'c1',start:TODAY,end:TODAY,initial:20000,fixed:[{id:'f',name:'Gym',amount:1500}],entries:[]}]};
  const v3=migrateState(JSON.parse(JSON.stringify(v2)));
  assert.strictEqual(v3.version,3); assert.strictEqual(v3.cycles[0].initial,20000);
  assert.strictEqual(v3.accounts.length,4); assert.strictEqual(v3.cycles[0].fixed[0].recurring,true);
});

test('Event planner: marriage advances, remaining, saving needed', ()=>{
  const ev={id:'m',name:'Marriage',date:'2027-03-10',items:[
    {id:'a',name:'Band baja',total:105000,payments:[{amount:5000,accountId:'bank',date:'2026-12-06'}]},
    {id:'b',name:'Tent + DJ',total:50000,payments:[{amount:2000,accountId:'cash',date:'2026-12-06'}]},
    {id:'c',name:'Bus booking',total:30000,payments:[{amount:5000,accountId:'bank',date:'2026-12-06'}]}]};
  const st=eventStats(ev,'2026-12-06');
  assert.strictEqual(st.total,185000); assert.strictEqual(st.paid,12000);
  assert.strictEqual(st.remaining,173000); assert.strictEqual(st.daysLeft,94);
  assert.strictEqual(st.savePerDay,1841);
  assert.deepStrictEqual(st.items.map(i=>i.remaining),[100000,48000,25000]);
  const bal=accountBalances({accounts:[{id:'bank',openingBalance:20000},{id:'cash',openingBalance:5000}],
    cycles:[],transfers:[],udharo:[],events:[ev]});
  assert.strictEqual(bal.bank,10000); assert.strictEqual(bal.cash,3000);
});

test('Charts: 12-month BS series includes spending and event advances', ()=>{
  const st={cycles:[{entries:[
    {kind:'daily',amount:300,date:'2026-12-06'},
    {kind:'daily',amount:1000,date:'2026-11-10'},
    {kind:'extra_in',amount:20000,date:'2026-12-01'}]}],
    events:[{items:[{payments:[{amount:12000,date:'2026-12-06'}]}]}]};
  const series=monthlySeries(st,'2026-12-06');
  assert.strictEqual(series.length,12);
  assert.strictEqual(series[0].label,'Baisakh'); assert.strictEqual(series[7].label,'Mangsir'); assert.strictEqual(series[7].total,12300);
  assert.strictEqual(series[6].label,'Kartik'); assert.strictEqual(series[6].total,1000);
  assert.deepStrictEqual(dailySeries(st.cycles[0]).map(d=>d.total),[1000,300]);
});

test('Prepaid gym Rs 2,500 for 3 months = Rs 834/month', ()=>{
  const prepaid={id:'pp1',total:2500,months:3,start:'2026-12-06',accountId:'cash'};
  const cycle={start:'2026-12-01',end:'2026-12-15',initial:20000,
    fixed:[{id:'gym',name:'Gym',amount:Math.ceil(2500/3),prepaid}],entries:[]};
  const cat=categoryStats(cycle)[0];
  assert.strictEqual(cat.budget,834); assert.strictEqual(cat.spent,834); assert.strictEqual(cat.remaining,0);
  assert.strictEqual(prepaidUntil(prepaid),'2027-03-03');
  const bal=accountBalances({accounts:[{id:'cash',openingBalance:5000}],cycles:[cycle],transfers:[],udharo:[],events:[]});
  assert.strictEqual(bal.cash,2500);
});

const {parsePaymentMessage, subscriptionStatus, advanceSubscription, makeStatementPdf, parseQuickShopLine, guessAisle} = require('../app.js');
test('Paste message parser: eSewa payment, bank credit, balance ignored', ()=>{
  const accounts=[{id:'esewa',name:'eSewa',type:'wallet'},{id:'bank',name:'Bank',type:'bank'}];
  const paid=parsePaymentMessage('Rs 800 paid to WorldLink via eSewa on 2026-12-07. Your balance is Rs 1,200.',accounts);
  assert.strictEqual(paid.kind,'daily'); assert.strictEqual(paid.amount,800);
  assert.strictEqual(paid.label,'WorldLink'); assert.strictEqual(paid.accountId,'esewa');
  assert.strictEqual(paid.date,'2026-12-07'); assert.strictEqual(paid.categoryKey,'internet');
  const credit=parsePaymentMessage('NPR 20,000 credited to your account from Salary on 01/12/2026. Balance NPR 25,000.',accounts);
  assert.strictEqual(credit.kind,'extra_in'); assert.strictEqual(credit.amount,20000);
  assert.strictEqual(parsePaymentMessage('hello, no money here',accounts),null);
});
test('Subscriptions: due status, monthly cost, advance by BS months', ()=>{
  const sub={id:'s',name:'Gym',amount:2500,everyMonths:3,nextDue:'2026-12-06',accountId:'cash'};
  assert.strictEqual(subscriptionStatus(sub,'2026-12-06').days,0);
  assert.strictEqual(subscriptionStatus(sub,'2026-12-06').monthly,834);
  assert.strictEqual(subscriptionStatus(sub,'2026-12-10').overdue,true);
  assert.strictEqual(advanceSubscription(sub).nextDue,'2027-03-04');
});

test('Update safety: older v3 data without new fields keeps entries', ()=>{
  const old={version:3,settings:{lang:'en',theme:'light',reminder:false,reminderTime:'20:00'},presets:[],
    activeCycleId:'c1',accounts:[{id:'cash',name:'Cash',openingBalance:0}],
    cycles:[{id:'c1',start:TODAY,end:TODAY,initial:20000,fixed:[],entries:[
      {id:'e1',kind:'daily',label:'Khaja',amount:150,date:TODAY,accountId:'cash'}]}],
    transfers:[],udharo:[],events:[]};
  const migrated=migrateState(JSON.parse(JSON.stringify(old)));
  assert.strictEqual(migrated.cycles[0].entries[0].amount,150);
  assert.deepStrictEqual(migrated.subscriptions,[]);
});

const {parseReceiptText, extractPdfText} = require('../app.js');
test('Receipt reader: total, merchant, date, category, account', ()=>{
  const accounts=[{id:'esewa',name:'eSewa',type:'wallet'}];
  const r=parseReceiptText('WORLDLINK INTERNET\nDate: 2026-12-07\nInternet package Rs 800\nVAT included\nGrand Total Rs 800\nPaid via eSewa',accounts);
  assert.strictEqual(r.amount,800); assert.strictEqual(r.label,'WORLDLINK INTERNET');
  assert.strictEqual(r.date,'2026-12-07'); assert.strictEqual(r.categoryKey,'internet');
  assert.strictEqual(r.accountId,'esewa');
  const grocery=parseReceiptText('Bhatbhateni Supermarket\nRice 1200\nOil 450\nTotal Amount 1650',accounts);
  assert.strictEqual(grocery.amount,1650); assert.strictEqual(grocery.categoryKey,'groceries');
  assert.strictEqual(parseReceiptText('no amounts here',accounts),null);
});
test('Receipt reader: PDF text layer extraction', async ()=>{
  const zlib=require('node:zlib');
  const content='BT (WORLDLINK INTERNET) Tj (Grand Total Rs 800) Tj ET';
  const stream=zlib.deflateSync(Buffer.from(content));
  const pdf=Buffer.concat([Buffer.from('%PDF-1.4\n1 0 obj<</Length '+stream.length+'/Filter/FlateDecode>>stream\n'),
    stream, Buffer.from('\nendstream endobj %%EOF')]);
  const text=await extractPdfText(pdf.buffer.slice(pdf.byteOffset,pdf.byteOffset+pdf.byteLength));
  assert.ok(text.includes('WORLDLINK INTERNET'));
  assert.strictEqual(parseReceiptText(text,[]).amount,800);
});

test('History monthly series: prepaid category does not crash and counts once', ()=>{
  const prepaid={id:'pp-history',total:2500,months:3,start:'2026-12-06',accountId:'cash'};
  const st={cycles:[
    {entries:[{kind:'daily',amount:300,date:'2026-12-06'}],fixed:[{name:'Gym',amount:834,prepaid}]},
    {entries:[],fixed:[{name:'Gym',amount:834,prepaid}]}
  ],events:[]};
  const series=monthlySeries(st,'2026-12-06');
  assert.strictEqual(series[7].total,2800);
});

const {parseChatExpenses} = require('../app.js');
test('Chat expense: gas cylinder + sandwich/espresso separated and categorised', ()=>{
  const accounts=[{id:'cash',name:'Cash'}];
  const items=parseChatExpenses('Just bought gas cylinder costs rs 2060 and ate sandwich and espresso costs rs 375',accounts,[],'2026-12-07');
  assert.strictEqual(items.length,2);
  assert.deepStrictEqual(items.map(x=>[x.label,x.amount,x.categoryName]),[
    ['Gas Cylinder',2060,'Household'],
    ['Sandwich & Espresso',375,'Mess / food']
  ]);
  const inr=parseChatExpenses('paid ₹500 for books via eSewa',[{id:'esewa',name:'eSewa'}],[],'2026-12-07');
  assert.strictEqual(inr[0].amount,800); assert.strictEqual(inr[0].categoryName,'Books / notes');
  assert.strictEqual(inr[0].accountId,'esewa');
});

test('Chat expense: Gym 2500 for 3 months is prepaid, not Rs 3 expense', ()=>{
  const items=parseChatExpenses('Gym 2500 for 3 months starts from today',[{id:'cash',name:'Cash'}],[],'2026-12-07');
  assert.strictEqual(items.length,1);
  assert.strictEqual(items[0].label,'Gym');
  assert.strictEqual(items[0].amount,2500);
  assert.strictEqual(items[0].prepaidMonths,3);
  assert.strictEqual(Math.ceil(items[0].amount/items[0].prepaidMonths),834);
});

const {migrateState: mig2, MEMBERS} = require('../app.js');
test('Family mode: old state migrates with student default + family presets', ()=>{
  const st=mig2({version:3,settings:{lang:'en'},presets:[],cycles:[{id:'c',entries:[],fixed:[]}]});
  assert.strictEqual(st.settings.mode,'student');
  assert.ok(st.presetsFamily.length>=5);
  assert.deepStrictEqual(MEMBERS,['Self','Spouse','Kids','Parents','Siblings','Home']);
});

const {pieSegments,sortedCategoriesByFrequency}=require('../app.js');
test('Pie segments + frequent category first',()=>{
  const segs=pieSegments([{label:'Food',value:75},{label:'Bus',value:25}]);
  assert.deepStrictEqual(segs.map(x=>x.pct),[75,25]);
  const cycle={fixed:[{id:'a',name:'A'},{id:'b',name:'B'}],entries:[{kind:'daily',categoryId:'b'},{kind:'daily',categoryId:'b'},{kind:'daily',categoryId:'a'}]};
  assert.strictEqual(sortedCategoriesByFrequency(cycle)[0].id,'b');
});

const {groupSpendEntries}=require('../app.js');
test('Repeated items group as x2 with dates kept',()=>{
  const g=groupSpendEntries([
    {kind:'daily',label:'Chicken Breast',amount:100,date:'2026-12-08'},
    {kind:'daily',label:'chicken breast',amount:100,date:'2026-12-07'},
    {kind:'daily',label:'Petrol',amount:300,date:'2026-12-07'}]);
  assert.strictEqual(g[0].items.length,2); assert.strictEqual(g[0].total,200);
  assert.deepStrictEqual(g[0].items.map(x=>x.date),['2026-12-08','2026-12-07']);
});

const {serializeState} = require('../app.js');
test('Salary account: cycle initial money credits chosen account', ()=>{
  const st={accounts:[{id:'bank',openingBalance:1000},{id:'cash',openingBalance:500}],
    cycles:[{initial:20000,initialAccountId:'bank',entries:[{kind:'daily',amount:300,accountId:'bank',date:TODAY}]}],
    transfers:[],udharo:[],events:[]};
  const bal=accountBalances(st);
  assert.strictEqual(bal.bank,20700); assert.strictEqual(bal.cash,500);
});
test('Receipt vault: serialized state keeps receiptId, not receipt data', ()=>{
  const st={cycles:[{entries:[{id:'e1',receiptId:'abc12345',receipt:'data:image/jpeg;base64,AAAA'}]}]};
  const copy=serializeState(st);
  assert.strictEqual(copy.cycles[0].entries[0].receiptId,'abc12345');
  assert.strictEqual(copy.cycles[0].entries[0].receipt,undefined);
  assert.strictEqual(st.cycles[0].entries[0].receipt,'data:image/jpeg;base64,AAAA');
});
test('Receipt reader: bank transaction report uses main NPR amount, not charge', ()=>{
  const r=parseReceiptText('Transaction Report\nNPR 1,265.00\nCharge Amount NPR 4.00\nElectricity',[]);
  assert.strictEqual(r.amount,1265);
  assert.strictEqual(r.categoryKey,'electricity');
});

const {rectifySameItemEntries,healSplitItemCategories,healMisplacedEntries} = require('../app.js');
test('Same item split across categories heals to proper newer category', ()=>{
  const st={cycles:[{fixed:[{id:'mess',name:'Mess / food'},{id:'meat',name:'Meat/ Fitness'},{id:'transport',name:'Transport'}],
    entries:[
      {kind:'daily',label:'Chicken Breast',amount:100,date:'2026-12-07',categoryId:'meat'},
      {kind:'daily',label:'Chicken Breast',amount:100,date:'2026-12-08',categoryId:'mess'},
      {kind:'daily',label:'Petrol',amount:300,date:'2026-12-07',categoryId:null},
      {kind:'daily',label:'Petrol',amount:300,date:'2026-12-08',categoryId:'transport'}
    ]}]};
  healSplitItemCategories(st);
  assert.deepStrictEqual(st.cycles[0].entries.map(e=>e.categoryId),['meat','meat','transport','transport']);
});
test('Setting item category rectifies older cycles by category name', ()=>{
  const st={cycles:[
    {fixed:[],entries:[{kind:'daily',label:' petrol ',amount:300,date:'2026-11-01',categoryId:null}]},
    {fixed:[{id:'transport',name:'Transport'}],entries:[{kind:'daily',label:'Petrol',amount:300,date:'2026-12-08',categoryId:'transport'}]}
  ]};
  rectifySameItemEntries(st,'Petrol','Transport','Self');
  assert.strictEqual(st.cycles[0].fixed[0].name,'Transport');
  assert.strictEqual(st.cycles[0].entries[0].categoryId,st.cycles[0].fixed[0].id);
  assert.strictEqual(st.cycles[0].entries[0].member,'Self');
});

test('Payment parser: comma amount fallback + short account name match', ()=>{
  const parsed=parsePaymentMessage('Nabil Bank alert: 1,200.00 debited at Bhatbhateni',[{id:'n1',name:'Nabil',type:'bank'}]);
  assert.strictEqual(parsed.amount,1200);
  assert.strictEqual(parsed.accountId,'n1');
});
test('Statement PDF paginates dynamically', ()=>{
  const rows=Array.from({length:40},(_,i)=>({date:'2026-11-'+String(1+(i%20)).padStart(2,'0'),label:'Item '+i,amount:100,kind:'daily'}))
    .sort((a,b)=>a.date.localeCompare(b.date));
  const pdf=makeStatementPdf(rows,'2026-11-01','2026-11-20',4000);
  assert.ok(pdf.includes('Page 2 of'));
});

test('Quick shop line parser + aisle guess', ()=>{
  assert.deepStrictEqual(parseQuickShopLine('chini 1kg 120'),{name:'chini',qty:1,unit:'kg',estPrice:120});
  assert.deepStrictEqual(parseQuickShopLine('dudh 2L 220'),{name:'dudh',qty:2,unit:'L',estPrice:220});
  assert.strictEqual(guessAisle('Arhar dal'),'grains');
  assert.strictEqual(guessAisle('Golbheda'),'tarkari');
});

test('Cycle end: recurring no-budget categories carry, one-off and expired prepaid do not', ()=>{
  const cycle={fixed:[
    {name:'Internet',amount:1000,recurring:true},
    {name:'Transport',amount:0,recurring:true},
    {name:'Form fee',amount:500,recurring:false},
    {name:'Gym',amount:834,recurring:true,prepaid:{start:'2026-08-26',months:3,total:2500}},
    {name:'Hostel',amount:9500,recurring:true,prepaid:{start:'2026-12-01',months:3,total:28500}},
  ]};
  const carry=carryFixedForNewCycle(cycle,'2026-12-16');
  assert.deepStrictEqual(carry.map(f=>f.name),['Internet','Transport','Gym','Hostel']);
  assert.strictEqual(carry[1].amount,0);
  assert.strictEqual(carry[2].prepaid,null); // prepaid ended before the new cycle starts
  assert.ok(carry[3].prepaid);
});
test('Cycle end: setup prefill derives from last cycle, none on first run', ()=>{
  assert.strictEqual(newCyclePrefill({cycles:[]},'2026-12-16'),null);
  const pre=newCyclePrefill({cycles:[{initialAccountId:'esewa',fixed:[{name:'Mess',amount:6000,recurring:true}]}]},'2026-12-16');
  assert.strictEqual(pre.initialAccountId,'esewa');
  assert.strictEqual(pre.start,'2026-12-16');
  assert.strictEqual(pre.end,endOfBsMonth('2026-12-16'));
  assert.deepStrictEqual(pre.fixed.map(f=>f.name),['Mess']);
});

test('Misplaced backdated entry moves to its own cycle, category remapped by name', ()=>{
  const st={cycles:[
    {id:'old',start:'2026-11-16',end:'2026-12-15',fixed:[{id:'t-old',name:'Transport',amount:0}],entries:[]},
    {id:'new',start:'2026-12-16',end:'2027-01-14',fixed:[{id:'t-new',name:'Transport',amount:0}],entries:[
      {id:'e1',kind:'daily',label:'Car practice',amount:500,date:'2026-12-10',categoryId:'t-new'},
      {id:'e2',kind:'daily',label:'Chiya',amount:50,date:'2026-12-16',categoryId:null},
      {id:'e3',kind:'daily',label:'Ancient',amount:10,date:'2026-01-01',categoryId:null}
    ]}
  ]};
  assert.strictEqual(healMisplacedEntries(st),1);
  assert.deepStrictEqual(st.cycles[1].entries.map(e=>e.id),['e2','e3']); // in-range and no-cycle entries stay
  assert.strictEqual(st.cycles[0].entries[0].id,'e1');
  assert.strictEqual(st.cycles[0].entries[0].categoryId,'t-old');
  assert.strictEqual(healMisplacedEntries(st),0); // idempotent
});

test('Backdated entry before first cycle creates its BS month cycle (Kartik case)', ()=>{
  // Real case 2026-12-16: app set up in Mangsir, Rs 650 form expense dated
  // 26 Kartik (2026-11-12) sat in Poush, so Spent this cycle read Rs 1,200
  // instead of Rs 550. No Kartik cycle existed for the heal to move it to.
  const st={accounts:[{id:'bank',openingBalance:10000},{id:'cash',openingBalance:0}],cycles:[
    {id:'mangsir',start:'2026-11-17',end:'2026-12-15',initial:0,closedAt:'2026-12-15',fixed:[],entries:[]},
    {id:'poush',start:'2026-12-16',end:'2027-01-14',initial:0,closedAt:null,
     fixed:[{id:'t-poush',name:'Transport',amount:0}],entries:[
      {id:'trial',kind:'daily',label:'Car Trial',amount:550,date:'2026-12-16',categoryId:null,accountId:'cash'},
      {id:'form',kind:'daily',label:'Car Trail Form',amount:650,date:'2026-11-12',categoryId:'t-poush',accountId:'bank'}
    ]}
  ]};
  assert.strictEqual(healMisplacedEntries(st),1);
  assert.deepStrictEqual(st.cycles.map(c=>c.start),['2026-10-18','2026-11-17','2026-12-16']); // Kartik created, order kept
  const kartik=st.cycles[0];
  assert.strictEqual(kartik.end,'2026-11-16');
  assert.ok(kartik.closedAt); // shows under Past cycles
  assert.deepStrictEqual(kartik.entries.map(e=>e.id),['form']);
  assert.strictEqual(kartik.fixed.find(f=>f.id===kartik.entries[0].categoryId).name,'Transport');
  const poush=st.cycles[2];
  assert.strictEqual(poush.entries.filter(e=>e.kind==='daily').reduce((a,e)=>a+e.amount,0),550);
  assert.strictEqual(accountBalances(st).bank,10000-650); // balance unchanged by the move
  assert.strictEqual(healMisplacedEntries(st),0); // idempotent, no second Kartik cycle
  assert.strictEqual(st.cycles.length,3);
});

test('Payment parser: ignores balance before amount, supports Devanagari/INR, handles refund policy wording', ()=>{
  const accounts=[{id:'nabil',name:'Nabil Bank',type:'bank'},{id:'esewa',name:'eSewa',type:'wallet'}];
  const balFirst=parsePaymentMessage('Dear customer, Rs 5,000 is your balance. NPR 250 debited at Bhatbhateni.',accounts);
  assert.strictEqual(balFirst.amount,250);
  assert.strictEqual(balFirst.kind,'daily');
  assert.strictEqual(balFirst.label,'Bhatbhateni');
  const devanagari=parsePaymentMessage('रु १,२०० paid to WorldLink via eSewa on २०२६-१२-०७. Balance रु ५,०००',accounts);
  assert.strictEqual(devanagari.amount,1200);
  assert.strictEqual(devanagari.date,'2026-12-07');
  assert.strictEqual(devanagari.accountId,'esewa');
  const inr=parsePaymentMessage('Paid ₹500 to Amazon',accounts);
  assert.strictEqual(inr.currency,'INR');
  assert.strictEqual(inr.originalAmount,500);
  assert.strictEqual(inr.amount,800);
  const policy=parsePaymentMessage('Rs 500 paid to Daraz (refund policy)',accounts);
  assert.strictEqual(policy.kind,'daily');
  assert.strictEqual(policy.label,'Daraz');
});

test('Chat parser: skips times, dates, and quantity units while extracting explicit date', ()=>{
  const t1=parseChatExpenses('bought coffee at 10:30 for Rs 200',[],[],'2026-12-07');
  assert.strictEqual(t1.length,1);
  assert.strictEqual(t1[0].amount,200);
  const t2=parseChatExpenses('2026-12-05 bought tea Rs 30',[],[],'2026-12-07');
  assert.strictEqual(t2.length,1);
  assert.strictEqual(t2[0].amount,30);
  assert.strictEqual(t2[0].date,'2026-12-05');
  const t3=parseChatExpenses('bought 200g badam Rs 400 and petrol 1.5L Rs 250 and milk 2 packets 120',[],[],'2026-12-07');
  assert.deepStrictEqual(t3.map(x=>x.amount),[400,250,120]);
});

test('Receipt parser: excludes total items, rejects invalid dates, supports INR and fuzzy bank match', ()=>{
  const r1=parseReceiptText('Total items: 5\nAmount NPR 500\nDate: 2026-13-05\nPaid via Nabil Bank',[{id:'n1',name:'Nabil',type:'bank'}]);
  assert.strictEqual(r1.amount,500);
  assert.strictEqual(r1.date,null);
  assert.strictEqual(r1.accountId,'n1');
  const r2=parseReceiptText('Supermart\nGrand Total ₹500',[]);
  assert.strictEqual(r2.currency,'INR');
  assert.strictEqual(r2.amount,800);
});

test('guessAisle routes fruits to fruits aisle and nuts to nuts aisle', ()=>{
  assert.strictEqual(guessAisle('Apple'),'fruits');
  assert.strictEqual(guessAisle('Banana'),'fruits');
  assert.strictEqual(guessAisle('Kera'),'fruits');
  assert.strictEqual(guessAisle('Aloo'),'tarkari');
  assert.strictEqual(guessAisle('Badam'),'nuts');
  assert.strictEqual(guessAisle('Peanut'),'nuts');
});

test('monthlySeries includes agriculture entries and transfer fees', ()=>{
  const st={
    cycles:[],
    events:[],
    agriculture:[
      {kind:'expense',amount:1500,date:'2026-12-06'},
      {kind:'sale',amount:4000,date:'2026-12-06'}
    ],
    transfers:[{amount:1000,fee:25,date:'2026-12-06'}]
  };
  const series=monthlySeries(st,'2026-12-06');
  assert.strictEqual(series[7].total,1525);
  assert.strictEqual(series[7].income,4000);
});

const {buildCsvExport} = require('../app.js');
test('CSV export includes cycle details, transfers with fees, udharo, events, agriculture, and escapes formulas', ()=>{
  const st={
    accounts:[{id:'bank',name:'Bank',openingBalance:10000},{id:'cash',name:'Cash',openingBalance:0}],
    cycles:[{fixed:[{id:'net',name:'Internet'}],entries:[{id:'e1',kind:'daily',label:'=SUM(A1)',amount:800,originalAmount:800,currency:'NPR',date:'2026-12-06',categoryId:'net',accountId:'bank',member:'Self',note:'Home wifi',createdAt:Date.UTC(2026,11,6,4,15)}]}],
    transfers:[{id:'t1',fromAccountId:'bank',toAccountId:'cash',amount:1000,fee:25,label:'ATM',date:'2026-12-06'}],
    udharo:[{id:'u1',person:'Ram',direction:'lent',amount:500,accountId:'cash',date:'2026-12-06',dueDate:'2026-12-20',repayments:[{id:'r1',amount:200,accountId:'cash',date:'2026-12-07'}]}],
    events:[{id:'ev1',name:'Marriage',items:[{id:'i1',name:'Tent',payments:[{id:'p1',amount:2000,accountId:'bank',date:'2026-12-06'}]}]}],
    agriculture:[{id:'a1',kind:'expense',label:'Urea',category:'Fertilizer',crop:'Wheat',amount:1200,accountId:'cash',date:'2026-12-06'}]
  };
  const csv=buildCsvExport(st);
  const lines=csv.split('\n');
  assert.strictEqual(lines[0],'section,date_bs,date_ad,time,kind,label,category,account,member,note,currency,original_amount,amount_npr,fee_npr');
  assert.ok(lines.some(l=>l.startsWith('cycle,') && l.includes("'=SUM(A1)") && l.includes('"Home wifi"') && l.includes('"Self"') && l.includes(',10:00,')));
  assert.ok(lines.some(l=>l.startsWith('transfer,') && l.endsWith(',1000,25')));
  assert.ok(lines.some(l=>l.startsWith('udharo,') && l.includes('"Ram"')));
  assert.ok(lines.some(l=>l.startsWith('udharo_repayment,') && l.includes(',200,0')));
  assert.ok(lines.some(l=>l.startsWith('event,') && l.includes('"Marriage - Tent"')));
  assert.ok(lines.some(l=>l.startsWith('agriculture,') && l.includes('"Fertilizer (Wheat)"')));
  const bal=accountBalances(st);
  assert.strictEqual(bal.bank,10000-800-1000-25-2000);
});

const {findDuplicateEntry,computeSplitShares,udharoNetByPerson,cycleComparison,lowStockHints} = require('../app.js');
test('savingsGoal reserves savings first and computes tomorrowLimit', ()=>{
  const cy=demoCycle(TODAY);
  cy.savingsGoal=2300;
  const c=compute(cy,TODAY);
  assert.strictEqual(c.savingsGoal,2300);
  assert.strictEqual(c.poolLeft,6440-2300); // 4140
  assert.strictEqual(c.todayLimit,Math.floor(4140/23)); // 180
  assert.strictEqual(c.tomorrowLimit,Math.floor(4140/22)); // 188
});

test('findDuplicateEntry flags matching kind/date/amount/label and ignores edited entry', ()=>{
  const st={cycles:[{entries:[{id:'e1',kind:'daily',label:'Chiya',amount:30,date:'2026-12-06'}]}]};
  assert.ok(findDuplicateEntry(st,{kind:'daily',label:' chiya ',amount:30,date:'2026-12-06'},null));
  assert.strictEqual(findDuplicateEntry(st,{kind:'daily',label:'chiya',amount:30,date:'2026-12-06'},'e1'),null);
  assert.strictEqual(findDuplicateEntry(st,{kind:'daily',label:'chiya',amount:40,date:'2026-12-06'},null),null);
});

test('computeSplitShares splits bill cleanly across user and friends', ()=>{
  const sp=computeSplitShares(1000,['Ram','Sita']);
  assert.strictEqual(sp.myShare,334);
  assert.deepStrictEqual(sp.friends,[{name:'Ram',share:333},{name:'Sita',share:333}]);
  assert.strictEqual(sp.myShare+sp.friends.reduce((a,f)=>a+f.share,0),1000);
});

test('udharoNetByPerson nets lent and borrowed amounts per person', ()=>{
  const nets=udharoNetByPerson([
    {person:'Ram',direction:'lent',amount:1000,repayments:[{amount:200}]},
    {person:'ram ',direction:'borrowed',amount:300,repayments:[]},
    {person:'Sita',direction:'borrowed',amount:500,repayments:[]}
  ]);
  assert.strictEqual(nets.length,2);
  assert.deepStrictEqual(nets.map(n=>[n.person,n.net]),[['Ram',500],['Sita',-500]]);
});

test('cycleComparison reports total and top category deltas vs previous cycle', ()=>{
  const prev={fixed:[{id:'m1',name:'Mess'}],entries:[{kind:'daily',categoryId:'m1',amount:2000},{kind:'daily',amount:500}]};
  const cur={fixed:[{id:'m2',name:'Mess'}],entries:[{kind:'daily',categoryId:'m2',amount:2500},{kind:'daily',amount:400}]};
  const cmp=cycleComparison(cur,prev);
  assert.strictEqual(cmp.previousTotal,2500);
  assert.strictEqual(cmp.currentTotal,2900);
  assert.strictEqual(cmp.diff,400);
  assert.strictEqual(cmp.pct,16);
  assert.strictEqual(cmp.categories[0].name,'Mess');
});

test('lowStockHints flags overdue recurring purchases not already on the list', ()=>{
  const cat=[
    {name:'Oil',lastQty:1,unit:'L',history:[{date:'2026-10-01'},{date:'2026-10-21'},{date:'2026-11-10'}]},
    {name:'Dal',lastQty:1,unit:'kg',history:[{date:'2026-10-01'},{date:'2026-11-01'}]}
  ];
  const hints=lowStockHints(cat,[{name:'Dal',bought:false}],'2026-12-02');
  assert.strictEqual(hints.length,1);
  assert.strictEqual(hints[0].name,'Oil');
  assert.strictEqual(hints[0].avgGap,20);
});

const {parseBulkShopLines, shoppingEstimateSummary, rateStatsForItem, shopDisplayRate} = require('../app.js');

test('parseBulkShopLines splits comma/newline/semicolon lists into parsed items', ()=>{
  const items=parseBulkShopLines('alu 2kg, pyaj 1kg\ndudh 2L 220; nun 1pkt');
  assert.strictEqual(items.length,4);
  assert.deepStrictEqual(
    items.map(i=>({name:i.name,qty:i.qty,unit:i.unit,estPrice:i.estPrice})),
    [
      {name:'alu',qty:2,unit:'kg',estPrice:0},
      {name:'pyaj',qty:1,unit:'kg',estPrice:0},
      {name:'dudh',qty:2,unit:'L',estPrice:220},
      {name:'nun',qty:1,unit:'pkt',estPrice:0}
    ]
  );
});

test('shoppingEstimateSummary separates known total from unpriced item count', ()=>{
  const sum=shoppingEstimateSummary([{estPrice:500},{estPrice:0},{estPrice:300}]);
  assert.deepStrictEqual(sum,{knownEst:800,missingCount:1,totalCount:3});
  assert.deepStrictEqual(shoppingEstimateSummary([]),{knownEst:0,missingCount:0,totalCount:0});
});

test('rateStatsForItem normalizes mixed g/kg history and computes min/avg/max/chg', ()=>{
  const cat={
    name:'Alu',
    unit:'kg',
    history:[
      {date:'2026-10-01',qty:500,unit:'g',paid:40},
      {date:'2026-11-01',qty:2,unit:'kg',paid:200}
    ]
  };
  const st=rateStatsForItem(cat);
  assert.strictEqual(st.unitLabel,'kg');
  assert.strictEqual(st.min,80);
  assert.strictEqual(st.max,100);
  assert.strictEqual(st.avg,90);
  assert.strictEqual(st.last,100);
  assert.strictEqual(st.chg,25);
});

test('shopDisplayRate matches compatible weight units and rejects incompatible units', ()=>{
  const cat={name:'Chini',unit:'g',history:[{date:'2026-11-01',qty:500,unit:'g',paid:60}]};
  assert.deepStrictEqual(shopDisplayRate(cat,{unit:'kg'}),{rate:120,unit:'kg'});
  assert.strictEqual(shopDisplayRate(cat,{unit:'pcs'}),null);
});

const {safeChipQty} = require('../app.js');

test('safeChipQty normalizes tiny <=5 g/ml fallback quantities to kg/L without changing real weights', ()=>{
  assert.deepStrictEqual(safeChipQty(1,'g'),{qty:1,unit:'kg',normalized:true});
  assert.deepStrictEqual(safeChipQty(2,'ml'),{qty:1,unit:'L',normalized:true});
  assert.deepStrictEqual(safeChipQty(250,'g'),{qty:250,unit:'g',normalized:false});
  assert.deepStrictEqual(safeChipQty(1,'kg'),{qty:1,unit:'kg',normalized:false});
  assert.deepStrictEqual(safeChipQty(60,'pcs'),{qty:60,unit:'pcs',normalized:false});
});

const {sanitizeLockTimeoutSec, shouldRelockAfter, validateEncryptedPayload} = require('../app.js');

test('sanitizeLockTimeoutSec allows only supported lock delays and defaults safely to 0', ()=>{
  assert.strictEqual(sanitizeLockTimeoutSec(0),0);
  assert.strictEqual(sanitizeLockTimeoutSec('30'),30);
  assert.strictEqual(sanitizeLockTimeoutSec(60),60);
  assert.strictEqual(sanitizeLockTimeoutSec(300),300);
  assert.strictEqual(sanitizeLockTimeoutSec(15),0);
  assert.strictEqual(sanitizeLockTimeoutSec(-5),0);
  assert.strictEqual(sanitizeLockTimeoutSec('abc'),0);
});

test('shouldRelockAfter respects background timestamp and grace timeout', ()=>{
  assert.strictEqual(shouldRelockAfter(0,100000,0),false);
  assert.strictEqual(shouldRelockAfter(1000,1000,0),true);
  assert.strictEqual(shouldRelockAfter(1000,25000,30),false);
  assert.strictEqual(shouldRelockAfter(1000,31000,30),true);
  assert.strictEqual(shouldRelockAfter(1000,60000,60),false);
  assert.strictEqual(shouldRelockAfter(1000,61000,60),true);
});

test('validateEncryptedPayload accepts valid AES-GCM envelopes and rejects malformed inputs', ()=>{
  const valid={
    format:'aaja-kati-encrypted-v1',
    salt:Buffer.alloc(16,1).toString('base64'),
    iv:Buffer.alloc(12,2).toString('base64'),
    data:Buffer.alloc(32,3).toString('base64')
  };
  assert.strictEqual(validateEncryptedPayload(valid),true);
  assert.strictEqual(validateEncryptedPayload(null),false);
  assert.strictEqual(validateEncryptedPayload({...valid,format:'wrong'}),false);
  assert.strictEqual(validateEncryptedPayload({...valid,iv:Buffer.alloc(8).toString('base64')}),false);
  assert.strictEqual(validateEncryptedPayload({...valid,salt:'!!!invalid!!!'}),false);
  assert.strictEqual(validateEncryptedPayload({...valid,data:Buffer.alloc(4).toString('base64')}),false);
});



