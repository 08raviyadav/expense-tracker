'use strict';
/* Aaja Kati? — daily safe-to-spend pacing. Offline, no account, no ads.
   Created by Ravi Yadav (github.com/08raviyadav). MIT — see LICENSE/NOTICE. */

// ---------- Bikram Sambat ----------
// Anchor: 1 Baisakh 2083 BS = 14 Apr 2026 AD.
// Month lengths 2083-2086 cross-checked against NepDate's published table and
// 2083 festival calendars (Jestha 2083 = 31d, Ashadh = 32d). 2087+ are
// provisional projections (official calendar is published only a few years
// ahead and sources disagree by a day in places) — update as years publish.
const BS_ANCHOR_AD = '2026-04-14';
const BS_MONTHS = {
  2083: [31,31,32,31,31,31,30,29,30,29,30,30],
  2084: [31,31,32,31,31,30,30,30,29,30,30,30],
  2085: [31,32,31,32,30,31,30,30,29,30,30,30],
  2086: [30,32,31,32,31,30,30,30,29,30,30,30],
  2087: [31,31,32,31,31,31,30,30,29,30,30,30],
  2088: [30,31,32,32,30,31,30,30,29,30,30,30],
  2089: [30,32,31,32,31,30,30,30,29,30,30,30],
  2090: [31,32,31,32,31,30,30,30,29,30,30,30],
};
const BS_MONTH_EN = ['Baisakh','Jestha','Ashadh','Shrawan','Bhadra','Ashwin','Kartik','Mangsir','Poush','Magh','Falgun','Chaitra'];
const BS_MONTH_NE = ['बैशाख','जेठ','असार','साउन','भदौ','असोज','कात्तिक','मंसिर','पुस','माघ','फागुन','चैत'];

function dayNum(iso){ const [y,m,d]=iso.split('-').map(Number); return Date.UTC(y,m-1,d)/86400000; }
function isoFromDayNum(n){ return new Date(n*86400000).toISOString().slice(0,10); }
function addDays(iso,n){ return isoFromDayNum(dayNum(iso)+n); }
function diffDays(a,b){ return dayNum(a)-dayNum(b); } // a - b
function todayIso(){
  // Asia/Kathmandu local date, regardless of device timezone.
  return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kathmandu',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
}
function adToBs(iso){
  let n = diffDays(iso, BS_ANCHOR_AD);
  let year = 2083;
  if(n < 0) return null;
  while(BS_MONTHS[year]){
    const yearDays = BS_MONTHS[year].reduce((a,b)=>a+b,0);
    if(n < yearDays){
      let month = 0;
      while(n >= BS_MONTHS[year][month]){ n -= BS_MONTHS[year][month]; month++; }
      return {year, month: month+1, day: n+1};
    }
    n -= yearDays; year++;
  }
  return null;
}
function bsToAd(year, month, day){
  if(!BS_MONTHS[year] || month<1 || month>12 || day<1 || day>BS_MONTHS[year][month-1]) return null;
  let n = 0;
  for(let y=2083;y<year;y++) n += BS_MONTHS[y].reduce((a,b)=>a+b,0);
  for(let m=0;m<month-1;m++) n += BS_MONTHS[year][m];
  return addDays(BS_ANCHOR_AD, n + day - 1);
}
function endOfBsMonth(iso){
  const bs = adToBs(iso); if(!bs) return addDays(iso,29);
  return bsToAd(bs.year, bs.month, BS_MONTHS[bs.year][bs.month-1]);
}
function fmtBs(iso, lang){
  const bs = adToBs(iso); if(!bs) return iso;
  return lang==='ne' ? `${bs.day} ${BS_MONTH_NE[bs.month-1]} ${bs.year}` : `${bs.day} ${BS_MONTH_EN[bs.month-1]} ${bs.year}`;
}
// Nepal-India peg: 1 INR = 1.6 NPR (user example: Rs 500 Nepal + Rs 500
// India = 500 + 800 = Rs 1,300 total, not 1,000).
const INR_TO_NPR = 1.6;
function toNpr(amount, currency){ return currency==='INR' ? Math.round(amount*INR_TO_NPR) : amount; }
function fmtAd(iso){
  const [y,m,d]=iso.split('-').map(Number);
  return `${d} ${['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][m-1]} ${y}`;
}

// ---------- Calculation engine (spec §6 — exact) ----------
function addBsMonths(iso, months){
  const bs=adToBs(iso); if(!bs) return addDays(iso,months*30);
  let y=bs.year, m=bs.month+months;
  while(m>12){ m-=12; y++; }
  const day=Math.min(bs.day, BS_MONTHS[y]?BS_MONTHS[y][m-1]:30);
  return bsToAd(y,m,day) || addDays(iso,months*30);
}
function prepaidUntil(prepaid){ return prepaid ? addDays(addBsMonths(prepaid.start,prepaid.months),-1) : null; }
function prepaidActiveIn(prepaid, cycle){
  if(!prepaid) return false;
  return diffDays(cycle.end,prepaid.start)>=0 && diffDays(prepaidUntil(prepaid),cycle.start)>=0;
}
function categoryStats(cycle){
  return cycle.fixed.map(f=>{
    let spent = cycle.entries.filter(e=>e.kind==='daily' && e.categoryId===f.id)
      .reduce((sum,e)=>sum+e.amount,0);
    if(f.prepaid && prepaidActiveIn(f.prepaid,cycle)) spent=Math.max(spent,f.amount);
    return {...f, budget:f.amount, spent, remaining:f.amount-spent,
      prepaidUntil:f.prepaid?prepaidUntil(f.prepaid):null};
  });
}
function compute(cycle, today){
  const cats = categoryStats(cycle);
  const catIds = new Set(cycle.fixed.map(f=>f.id));
  const fixedTotal = cats.reduce((sum,c)=>sum+c.budget,0); // total category budgets
  const categorySpent = cats.reduce((sum,c)=>sum+c.spent,0);
  // Budget is reserved; spending inside budget does not hit the daily pool
  // again. Only the part over budget eats the pool.
  const categoryReserved = cats.reduce((sum,c)=>sum+Math.max(c.budget,c.spent),0);
  const extraIn = cycle.entries.filter(e=>e.kind==='extra_in').reduce((s,e)=>s+e.amount,0);
  const uncat = cycle.entries.filter(e=>e.kind==='daily' && !catIds.has(e.categoryId));
  const dailySpent = uncat.reduce((s,e)=>s+e.amount,0);
  let spentToday = uncat.filter(e=>e.date===today).reduce((s,e)=>s+e.amount,0);
  cats.forEach(c=>{
    const before = cycle.entries.filter(e=>e.kind==='daily' && e.categoryId===c.id && e.date<today)
      .reduce((sum,e)=>sum+e.amount,0);
    const todayAmt=cycle.entries.filter(e=>e.kind==='daily'&&e.categoryId===c.id&&e.date===today).reduce((sum,e)=>sum+e.amount,0);
    spentToday += Math.max(0,before+todayAmt-c.budget) - Math.max(0,before-c.budget);
  });
  const totalReceived = cycle.initial + extraIn;
  const savingsGoal = Math.max(0, Math.round(Number(cycle.savingsGoal)||0));
  const poolLeft = totalReceived - categoryReserved - savingsGoal - dailySpent;
  const rawDaysLeft = diffDays(cycle.end, today) + 1;
  const daysLeft = Math.max(1, rawDaysLeft);
  const todayLimit = poolLeft + spentToday <= 0 ? 0 : Math.floor((poolLeft + spentToday)/daysLeft);
  const tomorrowLimit = daysLeft > 1 ? (poolLeft <= 0 ? 0 : Math.floor(poolLeft/(daysLeft - 1))) : 0;
  return {fixedTotal, categorySpent, categoryReserved, savingsGoal, extraIn, dailySpent, spentToday, totalReceived, poolLeft,
          daysLeft, rawDaysLeft, todayLimit, remainingToday: todayLimit - spentToday, tomorrowLimit,
          pastEnd: rawDaysLeft < 1};
}
/* Cycle-end carry-over: recurring categories move to the new cycle even
   when they have no budget (amount 0); an expired prepaid plan is dropped
   so its budget is reserved again instead of looking already paid. */
function carryFixedForNewCycle(cycle, start){
  return (cycle.fixed||[]).filter(f=>f.recurring!==false).map(f=>{
    const prepaid=f.prepaid && diffDays(prepaidUntil(f.prepaid),start)>=0 ? f.prepaid : null;
    return {name:f.name,amount:f.amount||0,prepaid,carry:true};
  });
}
/* When no cycle is active but an old one exists, setup is a new-cycle
   setup, not first onboarding — derive its prefill from the last cycle so
   gear/settings, tab switches and app restarts cannot lose the carry-over. */
function newCyclePrefill(st, today){
  const cycles=(st&&st.cycles)||[];
  if(!cycles.length) return null;
  const last=cycles[cycles.length-1];
  return {initial:'',initialAccountId:last.initialAccountId||'bank',
    savingsGoal:Math.max(0,Math.round(Number(last.savingsGoal)||0)),
    start:today,end:endOfBsMonth(today),fixed:carryFixedForNewCycle(last,today)};
}
function cycleSummary(cycle){
  const c = compute(cycle, cycle.end);
  const daily = cycle.entries.filter(e=>e.kind==='daily');
  const byDay = {};
  daily.forEach(e=>{ byDay[e.date]=(byDay[e.date]||0)+e.amount; });
  const days = Object.keys(byDay);
  const highest = days.length ? days.reduce((a,b)=>byDay[a]>=byDay[b]?a:b) : null;
  const span = Math.max(1, diffDays(cycle.end, cycle.start)+1);
  return {...c, span, avgPerDay: Math.round((c.dailySpent+c.categorySpent)/span),
          highestDay: highest, highestAmount: highest?byDay[highest]:0,
          baki: c.totalReceived - c.dailySpent - c.categorySpent};
}

// ---------- i18n ----------
const STR = {
  ne:{sub:'आज कति खर्च गर्न मिल्छ?',home:'घर',history:'हिसाब',cycle:'महिना',settings:'सेटिङ',
    remainingToday:'आज बाँकी',limitLine:(l,s)=>`आजको limit <b>Rs ${l}</b> · खर्च भयो <b>Rs ${s}</b>`,
    poolLeft:'बाँकी पैसा',daysLeft:'दिन बाँकी',quickAdd:'छिटो खर्च हाल्नुहोस्',custom:'अर्को खर्च',extraIn:'पैसा थपियो',
    todayEntries:'आजको खर्च',noToday:'आज केही खर्च हालिएको छैन',paisaSakiyo:'पैसा सकियो',over:'over',
    pastEnd:'महिना सकियो — नयाँ महिना सुरु गर्नुहोस्?',endStart:'सकाएर नयाँ सुरु गर्ने',
    reminderBanner:'आजको खर्च हाल्नु भयो?',onbTitle:'महिनामा कति पैसा आउँछ?',onbSub:'Hostel, mess, internet जस्ता fixed खर्च पहिले छुट्याइन्छ। बाँकीबाट हरेक दिन कति खर्च गर्न मिल्छ, app ले भन्छ।',
    amountReceived:'आएको पैसा (Rs)',startDate:'पैसा आएको मिति',endDate:'अर्को पैसा आउने मिति सम्म',
    fixedTitle:'Monthly category (पहिले छुट्याउने)',start:'सुरु गर्ने',demoBtn:'Sample हेर्ने (Demo)',
    hostel:'Hostel / कोठा भाडा',mess:'Mess / खाना',internet:'Internet',electricity:'बिजुली (Electricity)',gym:'Gym',water:'पानी (Water)',recharge:'Mobile recharge',coaching:'Coaching / tuition',transport:'Transport / bus pass',books:'Books / notes',formFee:'Exam form reserve',monthlyHint:'Internet, बिजुली, gym जस्ता हरेक महिना लाग्ने खर्च। पहिले छुट्याइन्छ, अर्को महिनामा पनि सर्छ।',addCategory:'+ Monthly category थप्ने',categoryName:'Category को नाम',budget:'Budget',spent:'खर्च भयो',remaining:'बाँकी',logSpend:'+ खर्च हाल्ने',category:'Category',dailyExpense:'Daily खर्च (category छैन)',overBudget:'budget भन्दा बढी',
    fixed:'Monthly categories',paid:'तिरिसकेको',addFixed:'Monthly category थप्ने',editCycle:'महिना मिलाउने',summary:'महिनाको हिसाब',
    received:'आएको',dailySpent:'दैनिक खर्च',baki:'बाँकी',avgDay:'दिनको औसत',highestDay:'सबैभन्दा बढी खर्च भएको दिन',
    pastCycles:'अघिल्ला महिना',noPast:'अघिल्लो महिना छैन',save:'Save गर्ने',cancel:'रद्द',delete:'हटाउने',edit:'मिलाउने',
    label:'के मा?',amount:'रकम',date:'मिति',undo:'Undo',deleted:'हटाइयो',saved:'Save भयो',
    language:'भाषा / Language',theme:'Dark mode',reminder:'बेलुका reminder',reminderTime:'Reminder समय',
    backup:'Backup',exportJson:'Backup download',importJson:'Backup restore',exportCsv:'CSV download',
    privacy:'तपाईंको हिसाब यही phone/browser मै बस्छ। Account छैन, ads छैन, data कतै पठाइँदैन।',
    deleteDemo:'Demo हटाउने',deleteAll:'सबै data हटाउने',confirmDeleteAll:'सबै हिसाब हटाउने हो? फर्काउन मिल्दैन।',
    demoBanner:'Demo हिसाब — यो तपाईंको real पैसा होइन',demoDelete:'Demo हटाउने',
    outrank:'Lok Sewa तयारीको लागि Outrank हेर्नुहोस्',footer:'Data तपाईंकै phone मा बस्छ',
    name:'नाम',addEntry:'खर्च हाल्ने',addExtra:'थपिएको पैसा हाल्ने',cycleDates:'महिना',
    invalidAmount:'रकम हाल्नुहोस्',invalidDates:'मिति मिलेन — सकिने मिति सुरु भन्दा पछि हुनुपर्छ',
    imported:'Backup restore भयो',importFail:'File मिलेन — Aaja Kati backup होइन जस्तो छ',
    notifDenied:'Notification permission मिलेन — app खोल्दा reminder देखिन्छ',
    installHint:'Phone मा app जस्तै राख्न: browser menu → Add to Home screen',currency:'पैसा कुन देशको?',npr:'NPR',inr:'INR',money:'पैसा',accounts:'Accounts',account:'Account',addAccount:'Account थप्ने',openingBalance:'Opening balance',transfer:'Transfer',addTransfer:'Transfer गर्ने',from:'बाट',to:'मा',udharo:'उधारो',addUdharo:'उधारो हाल्ने',person:'मान्छे',lent:'दिएको',borrowed:'लिएको',repay:'फिर्ता',dueDate:'फिर्ता मिति',search:'Search — merchant, category, account',analytics:'Analytics',recurring:'हरेक महिना दोहोरिने',encryptedBackup:'Encrypted backup',passphrase:'Backup passphrase',exportEncrypted:'Encrypted download',totalBalance:'जम्मा balance',archive:'Archive',archived:'Archived',noAccount:'Account छैन',income:'Income',topCategory:'Top category',events:'Events',addEvent:'Add event',eventName:'Event name',eventDate:'Event date',addItem:'Add item / vendor',itemName:'Item / vendor',totalAmount:'Total amount',advancePaid:'Advance paid',payAdvance:'Pay advance',paidSoFar:'Paid',stillToPay:'Still to pay',daysToGo:'days to go',savePerDay:'Save per day',savePerMonth:'Save per month',privacyLock:'Privacy र lock',biometricLock:'Biometric lock (fingerprint / face / PIN)',relockAfter:'फेरि lock हुने समय',blockScreenshots:'Screenshots / preview रोक्ने',lockNow:'अहिले lock गर्ने',hideAmounts:'रकम लुकाउने (Hide amounts)',plainExportWarn:'साधारण JSON/CSV backup encrypt हुँदैन। संवेदनशील डाटा सुरक्षित राख्न Encrypted backup प्रयोग गर्नुहोस्।'},
  en:{sub:'How much can you spend today?',home:'Home',history:'History',cycle:'Cycle',settings:'Settings',
    remainingToday:'Left for today',limitLine:(l,s)=>`Today's limit <b>Rs ${l}</b> · spent <b>Rs ${s}</b>`,
    poolLeft:'Money left',daysLeft:'Days left',quickAdd:'Quick add',custom:'Other expense',extraIn:'Money added',
    todayEntries:"Today's expenses",noToday:'Nothing logged today',paisaSakiyo:'Money finished',over:'over',
    pastEnd:'Cycle ended — start a new one?',endStart:'End & start new',
    reminderBanner:"Logged today's spending?",onbTitle:'How much money comes in a month?',onbSub:'Monthly categories like hostel, mess, internet, electricity and gym are reserved first. The app tells you what you can spend each day from what remains.',
    amountReceived:'Money received (Rs)',startDate:'Date received',endDate:'Until next money arrives',
    fixedTitle:'Monthly categories (reserved first)',start:'Start',demoBtn:'See sample (Demo)',
    hostel:'Hostel / room rent',mess:'Mess / food',internet:'Internet',electricity:'Electricity',gym:'Gym',water:'Water',recharge:'Mobile recharge',coaching:'Coaching / tuition',transport:'Transport / bus pass',books:'Books / notes',formFee:'Exam form reserve',monthlyHint:'Set a monthly budget per category, then log spending against it — e.g. Internet budget Rs 1,000, spent Rs 800, left Rs 200. Budgets are reserved first; overspending a category eats your daily pool.',addCategory:'+ Add monthly category',categoryName:'Category name',budget:'Budget',spent:'Spent',remaining:'Left',logSpend:'+ Log',category:'Category',dailyExpense:'Daily expense (no category)',overBudget:'over budget',
    fixed:'Monthly categories',paid:'Paid',addFixed:'Add monthly category',editCycle:'Edit cycle',summary:'Cycle summary',
    received:'Received',dailySpent:'Daily spending',baki:'Left over',avgDay:'Daily average',highestDay:'Highest-spend day',
    pastCycles:'Past cycles',noPast:'No past cycles',save:'Save',cancel:'Cancel',delete:'Delete',edit:'Edit',
    label:'What for?',amount:'Amount',date:'Date',undo:'Undo',deleted:'Deleted',saved:'Saved',
    language:'Language / भाषा',theme:'Dark mode',reminder:'Evening reminder',reminderTime:'Reminder time',
    backup:'Backup',exportJson:'Download backup',importJson:'Restore backup',exportCsv:'Download CSV',
    privacy:'Your hisab stays on this phone/browser. No account, no ads, data is never sent anywhere.',
    deleteDemo:'Delete demo',deleteAll:'Delete all data',confirmDeleteAll:'Delete all hisab? This cannot be undone.',
    demoBanner:'Demo hisab — not your real money',demoDelete:'Delete demo',
    outrank:'Preparing for Lok Sewa? Try Outrank',footer:'Data stays on your phone',
    name:'Name',addEntry:'Add expense',addExtra:'Add received money',cycleDates:'Cycle',
    invalidAmount:'Enter an amount',invalidDates:'Dates do not match — end must be after start',
    imported:'Backup restored',importFail:'File not recognised — not an Aaja Kati backup',
    notifDenied:'Notification permission not granted — reminder shows when you open the app',
    installHint:'To keep it like an app: browser menu → Add to Home screen',currency:'Currency',npr:'NPR',inr:'INR',money:'Money',accounts:'Accounts',account:'Account',addAccount:'Add account',openingBalance:'Opening balance',transfer:'Transfer',addTransfer:'Add transfer',from:'From',to:'To',udharo:'Udharo',addUdharo:'Add udharo',person:'Person',lent:'I lent',borrowed:'I borrowed',repay:'Repay',dueDate:'Due date',search:'Search merchant, category, account…',analytics:'Analytics',recurring:'Repeats every month',encryptedBackup:'Encrypted backup',passphrase:'Backup passphrase',exportEncrypted:'Download encrypted',totalBalance:'Total balance',archive:'Archive',archived:'Archived',noAccount:'No account',income:'Income',topCategory:'Top category',events:'Events',addEvent:'Add event',eventName:'Event name',eventDate:'Event date',addItem:'Add item / vendor',itemName:'Item / vendor',totalAmount:'Total amount',advancePaid:'Advance paid',payAdvance:'Pay advance',paidSoFar:'Paid',stillToPay:'Still to pay',daysToGo:'days to go',savePerDay:'Save per day',savePerMonth:'Save per month',privacyLock:'Privacy & lock',biometricLock:'Biometric lock (fingerprint / face / PIN)',relockAfter:'Re-lock after',blockScreenshots:'Block screenshots & app preview',lockNow:'Lock now',hideAmounts:'Hide amounts',plainExportWarn:'Plain JSON/CSV exports are unencrypted. Use Encrypted backup to protect your hisab off this phone.'},
};
const DEFAULT_PRESETS = [
  {id:'chiya',labelNe:'चिया',labelEn:'Chiya',amount:30},
  {id:'khaja',labelNe:'खाजा',labelEn:'Khaja',amount:150},
  {id:'bus',labelNe:'बस',labelEn:'Bus',amount:30},
  {id:'recharge',labelNe:'Recharge',labelEn:'Recharge',amount:100},
  {id:'photocopy',labelNe:'Photocopy',labelEn:'Photocopy',amount:50},
  {id:'other',labelNe:'अर्को',labelEn:'Other',amount:0},
];

const FAMILY_PRESETS=[
  {id:'groceries',labelNe:'तरकारी',labelEn:'Tarkari / groceries',amount:250},
  {id:'school',labelNe:'School',labelEn:'School',amount:500},
  {id:'medical',labelNe:'औषधि',labelEn:'Medical',amount:500},
  {id:'parents',labelNe:'आमाबुवा',labelEn:'Parents',amount:1000},
  {id:'electricity',labelNe:'बिजुली',labelEn:'Electricity / water',amount:1000},
  {id:'other',labelNe:'अर्को',labelEn:'Other',amount:0},
];
const MEMBERS=['Self','Spouse','Kids','Parents','Siblings','Home'];
function isFamily(){ return state.settings.mode==='family'; }
function activePresets(){ return isFamily()?(state.presetsFamily||FAMILY_PRESETS):state.presets; }
function monthlyCategories(){ const s=t();
  if(isFamily()) return ['Groceries / tarkari','School fees','Electricity','Water','Internet','Medical','Parents','House rent','EMI / loan','Festival reserve','Transport','Mobile recharge'];
  return [s.hostel,s.mess,s.internet,s.electricity,s.gym,s.water,s.recharge,s.coaching,s.transport,s.books,s.formFee]; }

// ---------- State ----------
const LS_KEY = 'aaja-kati-v1';
function uid(){ return Math.random().toString(36).slice(2,9) + Date.now().toString(36); }
function defaultAccounts(){
  return [{id:'cash',name:'Cash',type:'cash',openingBalance:0,archived:false},
          {id:'bank',name:'Bank',type:'bank',openingBalance:0,archived:false},
          {id:'esewa',name:'eSewa',type:'wallet',openingBalance:0,archived:false},
          {id:'khalti',name:'Khalti',type:'wallet',openingBalance:0,archived:false}];
}
function defaultState(){
  return {version:3, updatedAt:0, settings:{lang:'en',theme:'light',reminder:false,reminderTime:'20:00',mode:'student',hideAmounts:false},
          presets:JSON.parse(JSON.stringify(DEFAULT_PRESETS)),
          presetsFamily:JSON.parse(JSON.stringify(FAMILY_PRESETS)), cycles:[], activeCycleId:null,
          accounts:defaultAccounts(), transfers:[], udharo:[], events:[], subscriptions:[], agriculture:[]};
}

function normalizeItemLabel(label){
  return String(label||'').trim().replace(/\s+/g,' ').toLowerCase();
}
function categoryIdForCycle(cycle, categoryName){
  if(!cycle || !categoryName) return null;
  cycle.fixed=Array.isArray(cycle.fixed)?cycle.fixed:[];
  let cat=cycle.fixed.find(f=>normalizeItemLabel(f.name)===normalizeItemLabel(categoryName));
  if(!cat){
    cat={id:uid(),name:categoryName,amount:0,recurring:false};
    cycle.fixed.push(cat);
  }
  return cat.id;
}
/* One item = one category/tag. Setting Chicken Breast to Meat/Fitness (or
   Petrol to Transport) rectifies every earlier same-name entry, in every
   cycle. Category IDs are per-cycle, so map by category name and create a
   no-budget category in an older cycle when that name is missing there. */
function rectifySameItemEntries(st,label,categoryName,member){
  const key=normalizeItemLabel(label);
  if(!st || !key || (!categoryName && !member)) return 0;
  let changed=0;
  (st.cycles||[]).forEach(cycle=>{
    const targetCategoryId=categoryName ? categoryIdForCycle(cycle,categoryName) : null;
    (cycle.entries||[]).forEach(e=>{
      if(e.kind!=='daily' || normalizeItemLabel(e.label)!==key) return;
      if(targetCategoryId && e.categoryId!==targetCategoryId){ e.categoryId=targetCategoryId; e.categorySetAt=Date.now(); changed++; }
      if(member && e.member!==member){ e.member=member; changed++; }
    });
  });
  return changed;
}
/* Heal data already split across categories (e.g. Chicken Breast in both
   Meat/Fitness and Mess/food): the most recently set category wins. For
   older data with no set-time, a later-created category (e.g. custom
   Meat/Fitness after preset Mess/food) wins over entry date, because the
   user may have edited an older entry into the proper new category. */
function healSplitItemCategories(st){
  if(!st || !Array.isArray(st.cycles)) return 0;
  const groups=new Map();
  st.cycles.forEach(cycle=>(cycle.entries||[]).forEach(e=>{
    if(e.kind!=='daily') return;
    const key=normalizeItemLabel(e.label);
    if(!key) return;
    if(!groups.has(key)) groups.set(key,[]);
    groups.get(key).push({cycle,e});
  }));
  let changed=0;
  groups.forEach(rows=>{
    if(rows.length<2) return;
    const byNewest=[...rows].sort((a,b)=>
      String(b.e.date||'').localeCompare(String(a.e.date||'')) ||
      (b.e.createdAt||0)-(a.e.createdAt||0));
    const catRows=rows.filter(({cycle,e})=>e.categoryId &&
      (cycle.fixed||[]).some(f=>f.id===e.categoryId));
    const catRow=catRows.sort((a,b)=>
      (b.e.categorySetAt||0)-(a.e.categorySetAt||0) ||
      (b.cycle.fixed.findIndex(f=>f.id===b.e.categoryId)-
       a.cycle.fixed.findIndex(f=>f.id===a.e.categoryId)) ||
      String(b.e.date||'').localeCompare(String(a.e.date||'')) ||
      (b.e.createdAt||0)-(a.e.createdAt||0))[0];
    const memberRow=byNewest.find(({e})=>e.member);
    const categoryName=catRow ? catRow.cycle.fixed.find(f=>f.id===catRow.e.categoryId).name : null;
    const member=memberRow ? memberRow.e.member : null;
    if(categoryName || member)
      changed+=rectifySameItemEntries(st,rows[0].e.label,categoryName,member);
  });
  return changed;
}
/* The cycle containing a date, creating that BS month's cycle when it
   does not exist yet — e.g. a Kartik expense entered after the app was
   first set up in Mangsir. Without this the entry had nowhere to go and
   stayed in the active cycle, inflating "Spent this cycle". The new
   cycle is expense-only, closed, and inserted in date order so the
   newest cycle stays last. Dates before the BS table return null. */
function ensureCycleForDate(st, iso){
  if(!st || !Array.isArray(st.cycles) || !iso) return null;
  const existing=st.cycles.find(c=>iso>=c.start && iso<=c.end);
  if(existing) return existing;
  const bs=adToBs(iso); if(!bs) return null;
  const start=bsToAd(bs.year,bs.month,1), end=endOfBsMonth(iso);
  if(!start || !end) return null;
  const cycle={id:uid(),start,end,initial:0,initialAccountId:null,
    expenseOnly:true,closedAt:end,demo:false,fixed:[],entries:[]};
  const at=st.cycles.findIndex(c=>c.start>start);
  if(at===-1) st.cycles.push(cycle); else st.cycles.splice(at,0,cycle);
  return cycle;
}
/* An entry belongs to the cycle containing its date. Older builds put a
   backdated entry in the active cycle, so it showed in Recent and counted
   in "Spent this cycle". Move any such entry to its own cycle on load,
   creating that month's cycle when missing; category IDs are per-cycle,
   so remap by category name. Future-dated entries stay where they are. */
function healMisplacedEntries(st){
  if(!st || !Array.isArray(st.cycles)) return 0;
  let moved=0;
  st.cycles.slice().forEach(cycle=>{
    cycle.entries=Array.isArray(cycle.entries)?cycle.entries:[];
    const staying=[];
    cycle.entries.forEach(e=>{
      const target=(e.date && e.date<cycle.start)
        ? ensureCycleForDate(st,e.date)
        : (e.date && e.date>cycle.end)
          ? st.cycles.find(c=>c!==cycle && e.date>=c.start && e.date<=c.end)
          : null;
      if(!target || target===cycle){ staying.push(e); return; }
      const cat=(cycle.fixed||[]).find(f=>f.id===e.categoryId);
      if(cat) e.categoryId=categoryIdForCycle(target,cat.name);
      target.entries=Array.isArray(target.entries)?target.entries:[];
      target.entries.push(e); moved++;
    });
    cycle.entries=staying;
  });
  return moved;
}
function migrateState(p){
  if(!p || !Array.isArray(p.cycles)) return null;
  if(p.version===1){ p.version=2; if(p.settings) p.settings.lang='en'; }
  if(p.version===2){
    try{ localStorage.setItem('aaja-kati-v2-backup', JSON.stringify(p)); }catch(e){}
    p.version=3; p.accounts=defaultAccounts(); p.transfers=[]; p.udharo=[]; p.events=[]; p.updatedAt=p.updatedAt||0;
    p.cycles.forEach(c=>{ (c.fixed||[]).forEach(f=>{ if(f.recurring===undefined) f.recurring=true; }); });
  }
  if(p.version!==3) return null;
  p.accounts=p.accounts||defaultAccounts(); p.transfers=p.transfers||[]; p.udharo=p.udharo||[]; p.events=p.events||[]; p.subscriptions=p.subscriptions||[]; p.agriculture=p.agriculture||[]; p.shopping=p.shopping||{items:[]}; p.shoppingHistory=Array.isArray(p.shoppingHistory)?p.shoppingHistory:[]; p.itemCatalog=p.itemCatalog||[];
  p.settings=p.settings||defaultState().settings; p.settings.mode=p.settings.mode||'student'; p.presets=p.presets||JSON.parse(JSON.stringify(DEFAULT_PRESETS)); p.presetsFamily=p.presetsFamily||JSON.parse(JSON.stringify(FAMILY_PRESETS));
  p.cycles.forEach(c=>{ c.entries=Array.isArray(c.entries)?c.entries:[]; c.fixed=Array.isArray(c.fixed)?c.fixed:[]; c.entries.forEach(e=>{ if(e.receipt && !/^data:(image\/(jpeg|png|webp)|application\/pdf);base64,[A-Za-z0-9+/=]+$/.test(e.receipt)) delete e.receipt; if(e.receiptId && !/^[A-Za-z0-9_-]{6,80}$/.test(e.receiptId)) delete e.receiptId; }); });
  const cleanAmt=v=>{const n=Math.round(Number(v));return Number.isFinite(n)&&n>=0?n:0;};
  p.cycles.forEach(c=>{ c.initial=cleanAmt(c.initial); (c.fixed||[]).forEach(f=>{f.amount=cleanAmt(f.amount); if(f.prepaid) f.prepaid.total=cleanAmt(f.prepaid.total);}); c.entries.forEach(e=>{e.amount=cleanAmt(e.amount);}); });
  (p.accounts||[]).forEach(a=>{const n=Math.round(Number(a.openingBalance)); a.openingBalance=Number.isFinite(n)?n:0;});
  (p.transfers||[]).forEach(tr=>{tr.amount=cleanAmt(tr.amount); tr.fee=cleanAmt(tr.fee);});
  (p.events||[]).forEach(ev=>(ev.items||[]).forEach(it=>{it.total=cleanAmt(it.total); (it.payments||[]).forEach(pay=>{pay.amount=cleanAmt(pay.amount);});}));
  (p.agriculture||[]).forEach(a=>{a.amount=cleanAmt(a.amount);});
  (p.udharo||[]).forEach(u=>{u.amount=cleanAmt(u.amount);(u.repayments||[]).forEach(r=>{r.amount=cleanAmt(r.amount);});});
  healMisplacedEntries(p);
  healSplitItemCategories(p);
  if(p.settings && !p.settings.shoppingTestDataCleared20261209){
    const testRecords=new Set([
      'chini|2026-12-09|3|2300','chini|2026-12-09|3|2301',
      'arhar dal|2026-12-08|5|500'
    ]);
    p.itemCatalog=(p.itemCatalog||[]).map(cat=>{
      cat.history=(cat.history||[]).filter(h=>
        !testRecords.has(normalizeItemLabel(cat.name)+'|'+h.date+'|'+h.qty+'|'+h.paid));
      const last=cat.history[cat.history.length-1];
      cat.buyCount=cat.history.length;
      if(last){ cat.lastQty=last.qty; cat.lastPricePerUnit=last.perUnit; cat.lastPaidDate=last.date; }
      else { delete cat.lastQty; delete cat.lastPricePerUnit; delete cat.lastPaidDate; }
      return cat;
    }).filter(cat=>cat.history.length);
    p.settings.shoppingTestDataCleared20261209=true;
  }
  return p;
}
let state = defaultState();
let view = 'home';
let shoppingTab='current';
let memberFilter='';
let selectedPieCategory='';
let loadedUpdatedAt=0;
const receiptCache=new Map();
function serializeState(st){
  const copy=JSON.parse(JSON.stringify(st||state));
  (copy.cycles||[]).forEach(c=>(c.entries||[]).forEach(e=>delete e.receipt));
  return copy;
}
function normalizeReceipts(st){
  let changed=false; const jobs=[];
  (st.cycles||[]).forEach(c=>(c.entries||[]).forEach(e=>{
    if(e.receipt){
      if(!e.receiptId) e.receiptId=uid();
      receiptCache.set(e.receiptId,e.receipt);
      jobs.push(receiptVaultPut(e.receiptId,e.receipt));
      delete e.receipt; changed=true;
    }
  }));
  return {changed,jobs};
}
async function preloadReceipts(st){
  const ids=[...new Set((st.cycles||[]).flatMap(c=>(c.entries||[]).map(e=>e.receiptId).filter(Boolean)))];
  let loaded=0;
  await Promise.all(ids.map(async id=>{
    if(receiptCache.has(id)) return;
    const data=await receiptVaultGet(id);
    if(data){ receiptCache.set(id,data); loaded++; }
  }));
  return loaded;
}
async function stateForBackup(){
  const copy=serializeState(state);
  for(const c of copy.cycles||[]) for(const e of c.entries||[]){
    if(e.receiptId){
      const data=receiptCache.get(e.receiptId)||await receiptVaultGet(e.receiptId);
      if(data) e.receipt=data;
    }
  }
  return copy;
}
function receiptDataFor(entry){
  return entry ? (entry.receipt||receiptCache.get(entry.receiptId)||'') : '';
}
function loadState(){
  try{ const raw = localStorage.getItem(LS_KEY); if(raw){ const p=migrateState(JSON.parse(raw)); if(p) state=p; } }catch(e){}
  const norm=normalizeReceipts(state); if(norm.changed) Promise.all(norm.jobs).then(()=>saveState()).catch(()=>{});
  loadedUpdatedAt=state.updatedAt||0;
  idbLoad();
}
function syncShoppingNotification(){ try{ const marked=(state.shopping&&state.shopping.items||[]).filter(i=>!i.bought&&(i.inCart||i.remind));
 if(window.AndroidBridge&&AndroidBridge.updateShoppingNotif) AndroidBridge.updateShoppingNotif(marked.some(i=>i.remind)?`🔔 Don't forget (${marked.length})`:marked.length?`To buy (${marked.length})`:'',marked.map(i=>`${i.remind?'★':'•'} ${i.name} — ${i.qty} ${i.unit}`).join('\n'),!!marked.length); }catch(e){} }
let _quotaWarned=false;
function saveState(){ syncShoppingNotification();
  state.updatedAt=Date.now();
  try{ if(window.AndroidBridge && AndroidBridge.setReminder)
    AndroidBridge.setReminder(!!state.settings.reminder, state.settings.reminderTime||'20:00'); }catch(e){}
  try{
    // Keep yesterday's snapshot so a bad update/migration can be rolled back.
    const prevDay=localStorage.getItem('aaja-kati-prev-day');
    const raw=localStorage.getItem(LS_KEY);
    if(raw && prevDay!==todayIso()){
      localStorage.setItem('aaja-kati-prev-state', raw);
      localStorage.setItem('aaja-kati-prev-day', todayIso());
    }
    localStorage.setItem(LS_KEY, JSON.stringify(serializeState(state)));
  }catch(e){
    if(!_quotaWarned && typeof document!=='undefined' && $('#toast')){
      _quotaWarned=true;
      toast('Storage nearly full — download a backup in Settings');
    }
  }
  idbSave();
}
// IndexedDB mirror: localStorage loads instantly, IDB is the durable store.
let _idbPromise=null;
function idbOpen(){ if(_idbPromise) return _idbPromise; _idbPromise=new Promise((res,rej)=>{
  if(typeof indexedDB==='undefined') return rej(new Error('no idb'));
  const r=indexedDB.open('aaja-kati',2);
  r.onupgradeneeded=()=>{ const db=r.result; if(!db.objectStoreNames.contains('kv')) db.createObjectStore('kv'); if(!db.objectStoreNames.contains('receipts')) db.createObjectStore('receipts'); };
  r.onsuccess=()=>res(r.result); r.onerror=()=>rej(r.error);
}); return _idbPromise; }
function idbSave(){ idbOpen().then(db=>{ const tx=db.transaction('kv','readwrite');
  tx.objectStore('kv').put(JSON.stringify(serializeState(state)),'state'); }).catch(()=>{}); }
function receiptVaultPut(id,data){
  if(!id||!data) return Promise.resolve(false);
  receiptCache.set(id,data);
  return idbOpen().then(db=>new Promise(res=>{
    const tx=db.transaction('receipts','readwrite');
    tx.objectStore('receipts').put(data,id);
    tx.oncomplete=()=>res(true); tx.onerror=()=>res(false);
  })).catch(()=>false);
}
function receiptVaultGet(id){
  if(!id) return Promise.resolve('');
  if(receiptCache.has(id)) return Promise.resolve(receiptCache.get(id));
  return idbOpen().then(db=>new Promise(res=>{
    const req=db.transaction('receipts','readonly').objectStore('receipts').get(id);
    req.onsuccess=()=>{ if(req.result) receiptCache.set(id,req.result); res(req.result||''); };
    req.onerror=()=>res('');
  })).catch(()=> '');
}
function receiptVaultClear(){
  receiptCache.clear();
  return idbOpen().then(db=>new Promise(res=>{
    const tx=db.transaction('receipts','readwrite');
    tx.objectStore('receipts').clear();
    tx.oncomplete=()=>res(true); tx.onerror=()=>res(false);
  })).catch(()=>false);
}
function idbLoad(){ idbOpen().then(db=>{ const tx=db.transaction('kv','readonly');
  const req=tx.objectStore('kv').get('state');
  req.onsuccess=()=>{ try{ if(!req.result) { idbSave(); return; }
    const p=migrateState(JSON.parse(req.result));
    if(p && (p.updatedAt||0)>(state.updatedAt||0) && (state.updatedAt||0)===loadedUpdatedAt){ state=p; loadedUpdatedAt=p.updatedAt||0; const n=normalizeReceipts(state); Promise.all(n.jobs).then(()=>preloadReceipts(state)).then(()=>{ if(n.changed) saveState(); render(); }); }
    else { idbSave(); preloadReceipts(state).then(n=>{ if(n) render(); }); }
  }catch(e){} };
}).catch(()=>{}); }
function activeCycle(){ return state.cycles.find(c=>c.id===state.activeCycleId) || null; }
function cycleOfEntry(entry){
  if(!entry) return activeCycle();
  return (state.cycles||[]).find(c=>(c.entries||[]).some(e=>e.id===entry.id)) || activeCycle();
}
function accountBalances(st){
  st=st||state;
  const bal={}; (st.accounts||[]).forEach(a=>bal[a.id]=a.openingBalance||0);
  (st.cycles||[]).forEach(c=>{ if(c.initialAccountId&&bal[c.initialAccountId]!==undefined) bal[c.initialAccountId]+=c.initial||0; (c.entries||[]).forEach(e=>{
    if(!e.accountId || bal[e.accountId]===undefined) return;
    if(e.kind==='extra_in') bal[e.accountId]+=e.amount;
    else if(e.kind==='daily') bal[e.accountId]-=e.amount;
  }); });
  (st.transfers||[]).forEach(tr=>{
    if(bal[tr.fromAccountId]!==undefined) bal[tr.fromAccountId]-=tr.amount+(tr.fee||0);
    if(bal[tr.toAccountId]!==undefined) bal[tr.toAccountId]+=tr.amount;
  });
  (st.udharo||[]).forEach(u=>{
    const repaid=(u.repayments||[]).reduce((sum,r)=>sum+r.amount,0);
    if(u.accountId && bal[u.accountId]!==undefined)
      bal[u.accountId]+= u.direction==='lent' ? -u.amount : u.amount;
    (u.repayments||[]).forEach(r=>{ const acc=r.accountId||u.accountId;
      if(acc && bal[acc]!==undefined) bal[acc]+= u.direction==='lent' ? r.amount : -r.amount; });
  });
  const seenPrepaid=new Set();
  (st.cycles||[]).forEach(c=>(c.fixed||[]).forEach(f=>{
    if(f.prepaid && f.prepaid.accountId && !seenPrepaid.has(f.prepaid.id)){
      seenPrepaid.add(f.prepaid.id);
      if(bal[f.prepaid.accountId]!==undefined) bal[f.prepaid.accountId]-=f.prepaid.total;
    }
  }));
  (st.events||[]).forEach(ev=>(ev.items||[]).forEach(it=>(it.payments||[]).forEach(pay=>{
    if(pay.accountId && bal[pay.accountId]!==undefined) bal[pay.accountId]-=pay.amount;
  })));
  (st.agriculture||[]).forEach(a=>{ if(a.accountId && bal[a.accountId]!==undefined) bal[a.accountId]+= a.kind==='sale' ? a.amount : -a.amount; });
  return bal;
}
function eventStats(ev, today){
  const items=(ev.items||[]).map(it=>{
    const paid=(it.payments||[]).reduce((sum,p)=>sum+p.amount,0);
    return {...it,paid,remaining:Math.max(0,it.total-paid)};
  });
  const total=items.reduce((s,i)=>s+i.total,0);
  const paid=items.reduce((s,i)=>s+i.paid,0);
  const remaining=Math.max(0,total-paid);
  const daysLeft=Math.max(0,diffDays(ev.date,today||todayIso()));
  return {items,total,paid,remaining,daysLeft,
    savePerDay:daysLeft>0?Math.ceil(remaining/daysLeft):remaining,
    savePerMonth:daysLeft>0?Math.ceil(remaining/Math.max(1,daysLeft/30)):remaining};
}
function udharoOutstanding(u){ return Math.max(0,u.amount-(u.repayments||[]).reduce((s,r)=>s+r.amount,0)); }
function findDuplicateEntry(st, candidate, ignoreId){
  const key=normalizeItemLabel(candidate&&candidate.label);
  if(!st||!candidate||!key||!candidate.amount||!candidate.date) return null;
  for(const c of (st.cycles||[])){
    for(const e of (c.entries||[])){
      if(ignoreId && e.id===ignoreId) continue;
      if(e.kind===candidate.kind && e.date===candidate.date && e.amount===candidate.amount && normalizeItemLabel(e.label)===key) return e;
    }
  }
  return null;
}
function computeSplitShares(total, friendNames){
  const names=(friendNames||[]).map(n=>String(n||'').trim()).filter(Boolean);
  const parts=1+names.length;
  if(!(total>0) || parts<2) return {myShare:total,friends:[]};
  const base=Math.floor(total/parts);
  let rem=total-base*parts;
  const myShare=base+(rem>0?(rem--,1):0);
  const friends=names.map(name=>{
    const share=base+(rem>0?(rem--,1):0);
    return {name,share};
  });
  return {myShare,friends};
}
function udharoNetByPerson(list){
  const map=new Map();
  (list||[]).forEach(u=>{
    const name=String(u.person||'').trim(); if(!name) return;
    const key=normalizeItemLabel(name);
    if(!map.has(key)) map.set(key,{person:name,lentOut:0,borrowedOut:0,net:0,count:0});
    const row=map.get(key);
    const out=udharoOutstanding(u);
    if(u.direction==='lent') row.lentOut+=out; else row.borrowedOut+=out;
    row.net=row.lentOut-row.borrowedOut;
    row.count++;
  });
  return [...map.values()].filter(r=>r.lentOut>0||r.borrowedOut>0).sort((a,b)=>Math.abs(b.net)-Math.abs(a.net));
}
function cycleComparison(curCycle, prevCycle){
  if(!curCycle||!prevCycle) return null;
  const catTotals=cy=>{
    const map={};
    const cats=categoryStats(cy);
    const ids=new Set((cy.fixed||[]).map(f=>f.id));
    let total=0;
    cats.forEach(c=>{ if(c.spent>0){ map[c.name]=(map[c.name]||0)+c.spent; total+=c.spent; } });
    (cy.entries||[]).filter(e=>e.kind==='daily'&&!ids.has(e.categoryId)).forEach(e=>{
      map.Daily=(map.Daily||0)+e.amount; total+=e.amount;
    });
    return {total,map};
  };
  const cur=catTotals(curCycle), prev=catTotals(prevCycle);
  const pct=(a,b)=>b>0?Math.round((a-b)/b*100):null;
  const names=new Set([...Object.keys(cur.map),...Object.keys(prev.map)]);
  const categories=[...names].map(name=>{
    const c=cur.map[name]||0, p=prev.map[name]||0;
    return {name,current:c,previous:p,diff:c-p,pct:pct(c,p)};
  }).filter(x=>x.previous>0&&Math.abs(x.diff)>0).sort((a,b)=>Math.abs(b.diff)-Math.abs(a.diff)).slice(0,3);
  return {currentTotal:cur.total,previousTotal:prev.total,diff:cur.total-prev.total,pct:pct(cur.total,prev.total),categories};
}
function lowStockHints(catalog, openItems, today){
  const ref=today||todayIso();
  const openSet=new Set((openItems||[]).filter(i=>!i.bought).map(i=>normalizeItemLabel(i.name)));
  const out=[];
  (catalog||[]).forEach(c=>{
    const key=normalizeItemLabel(c.name);
    if(!key||openSet.has(key)) return;
    const dates=[...new Set((c.history||[]).map(h=>h.date).filter(Boolean))].sort();
    if(dates.length<2) return;
    let gapSum=0;
    for(let i=1;i<dates.length;i++) gapSum+=Math.max(1,diffDays(dates[i],dates[i-1]));
    const avgGap=Math.round(gapSum/(dates.length-1));
    const daysSince=diffDays(ref,dates[dates.length-1]);
    if(avgGap>=3 && daysSince>=Math.round(avgGap*0.9)){
      out.push({name:c.name,qty:c.lastQty||1,unit:c.unit||'pcs',avgGap,daysSince});
    }
  });
  return out.sort((a,b)=>(b.daysSince-b.avgGap)-(a.daysSince-a.avgGap)).slice(0,4);
}
function searchTransactions(st, query){
  const q=String(query||'').trim().toLowerCase(); if(!q) return [];
  const out=[];
  (st.cycles||[]).forEach(c=>(c.entries||[]).forEach(e=>{
    const cat=(c.fixed||[]).find(f=>f.id===e.categoryId);
    const acc=(st.accounts||[]).find(a=>a.id===e.accountId);
    const hay=[e.label,e.note,e.member,cat&&cat.name,acc&&acc.name,e.kind,String(e.amount)].join(' ').toLowerCase();
    if(hay.includes(q)) out.push({...e,categoryName:cat?cat.name:'',accountName:acc?acc.name:''});
  }));
  return out.sort((a,b)=>b.date.localeCompare(a.date));
}
function monthlyAnalytics(cycle){
  const byCategory={}, byAccount={}; let income=cycle.initial||0, spent=0;
  (cycle.entries||[]).forEach(e=>{
    if(e.kind==='extra_in') income+=e.amount;
    if(e.kind==='daily'){ spent+=e.amount;
      const cat=(cycle.fixed||[]).find(f=>f.id===e.categoryId);
      const cn=cat?cat.name:'Daily'; byCategory[cn]=(byCategory[cn]||0)+e.amount;
      const acc=(state.accounts||[]).find(a=>a.id===e.accountId);
      const an=acc?acc.name:'No account'; byAccount[an]=(byAccount[an]||0)+e.amount;
    }
  });
  (cycle.fixed||[]).forEach(f=>{ if(f.prepaid && prepaidActiveIn(f.prepaid,cycle)){ const logged=(cycle.entries||[]).filter(e=>e.kind==='daily'&&e.categoryId===f.id).reduce((a,e)=>a+e.amount,0); const extra=Math.max(0,(f.amount||0)-logged); if(extra>0){spent+=extra; byCategory[f.name]=(byCategory[f.name]||0)+extra;} } });
  const top=Object.entries(byCategory).sort((a,b)=>b[1]-a[1])[0]||null;
  return {income,spent,byCategory,byAccount,topCategory:top?{name:top[0],amount:top[1]}:null};
}
function monthlySeries(st, today){
  const cur=adToBs(today||todayIso()); if(!cur) return [];
  const out=[];
  for(let m=1;m<=12;m++){
    out.push({year:cur.year,month:m,label:BS_MONTH_EN[m-1],labelNe:BS_MONTH_NE[m-1],total:0,income:0});
  }
  (st.cycles||[]).forEach(c=>(c.entries||[]).forEach(e=>{
    const bs=adToBs(e.date); if(!bs) return;
    const row=out.find(r=>r.year===bs.year&&r.month===bs.month); if(!row) return;
    if(e.kind==='daily') row.total+=e.amount;
    if(e.kind==='extra_in') row.income+=e.amount;
  }));
  (st.cycles||[]).forEach(c=>{ if(c.initial){ const bs=adToBs(c.start); const row=bs&&out.find(r=>r.year===bs.year&&r.month===bs.month); if(row) row.income+=c.initial; } });
  // Prepaid payments and event advances are real cash out in their month too.
  const seenPrepaid=new Set();
  (st.cycles||[]).forEach(c=>(c.fixed||[]).forEach(f=>{
    if(f.prepaid && f.prepaid.id && !seenPrepaid.has(f.prepaid.id)){
      seenPrepaid.add(f.prepaid.id);
      const bs=adToBs(f.prepaid.start); if(!bs) return;
      const row=out.find(r=>r.year===bs.year&&r.month===bs.month);
      if(row) row.total+=f.prepaid.total||0;
    }
  }));
  (st.events||[]).forEach(ev=>(ev.items||[]).forEach(it=>(it.payments||[]).forEach(pay=>{
    const bs=adToBs(pay.date); if(!bs) return;
    const row=out.find(r=>r.year===bs.year&&r.month===bs.month); if(row) row.total+=pay.amount;
  })));
  (st.agriculture||[]).forEach(a=>{
    const bs=adToBs(a.date); if(!bs) return;
    const row=out.find(r=>r.year===bs.year&&r.month===bs.month); if(!row) return;
    if(a.kind==='sale') row.income+=a.amount||0;
    else row.total+=a.amount||0;
  });
  (st.transfers||[]).forEach(tr=>{
    if(!tr.fee) return;
    const bs=adToBs(tr.date); if(!bs) return;
    const row=out.find(r=>r.year===bs.year&&r.month===bs.month);
    if(row) row.total+=tr.fee;
  });
  return out;
}
function dailySeries(cycle){
  const by={};
  (cycle.entries||[]).filter(e=>e.kind==='daily').forEach(e=>{ by[e.date]=(by[e.date]||0)+e.amount; });
  return Object.keys(by).sort().map(date=>({date,total:by[date]}));
}
const PIE_COLORS=['#EA580C','#16A34A','#2563EB','#9333EA','#DC2626','#0891B2','#CA8A04','#DB2777','#65A30D','#475569'];
function pieSegments(rows){
  const total=rows.reduce((a,r)=>a+r.value,0); if(!total) return [];
  let acc=0;
  return rows.map((r,i)=>{ const pct=r.value/total*100; const seg={label:r.label,value:r.value,pct:Math.round(pct),start:acc,end:acc+pct,color:PIE_COLORS[i%PIE_COLORS.length]}; acc+=pct; return seg; });
}
function pieChart(rows, cycle){
  const segs=pieSegments(rows); if(!segs.length) return '<div class="empty">No spending yet</div>';
  const total=rows.reduce((a,r)=>a+r.value,0);
  const sel=segs.find(x=>x.label===selectedPieCategory)||null;
  const R=70, C=2*Math.PI*R;
  const circles=segs.map(x=>{
    const len=Math.max(0,(x.end-x.start)/100*C-2);
    const off=-(x.start/100*C);
    const dim=sel&&sel.label!==x.label;
    return `<circle cx="90" cy="90" r="${R}" fill="none" stroke="${x.color}" stroke-width="34" stroke-dasharray="${len} ${C-len}" stroke-dashoffset="${off}" transform="rotate(-90 90 90)" opacity="${dim?0.25:1}" data-pie-slice="${esc(x.label)}" style="cursor:pointer"><title>${esc(x.label)} ${x.pct}%</title></circle>`;
  }).join('');
  const items=sel&&cycle?groupSpendEntries((cycle.entries||[]).filter(e=>{
    if(e.kind!=='daily') return false;
    const cat=(cycle.fixed||[]).find(f=>f.id===e.categoryId);
    return (cat?cat.name:'Daily')===sel.label;
  })):[];
  return `<div class="pie-center"><svg class="pie-svg" viewBox="0 0 180 180" role="img" aria-label="Spending pie chart">${circles}</svg>
  <div class="pie-center-label">${sel?`<small>${esc(sel.label)}</small><strong class="pie-pct">${sel.pct}%</strong><b>Rs ${fmtRs(sel.value)}</b>`:`<small>Total</small><strong>Rs ${fmtRs(total)}</strong>`}</div></div>
  <div class="pie-legend">${segs.map(x=>`<button type="button" class="pie-leg ${sel&&sel.label===x.label?'selected':''}" data-pie-slice="${esc(x.label)}"><span class="pie-dot" style="background:${x.color}"></span><span>${esc(x.label)}</span><b>${x.pct}% · Rs ${fmtRs(x.value)}</b></button>`).join('')}</div>
  ${sel?`<div class="pie-items">${items.map(g=>`<div class="kv"><span>${esc(g.label)}${g.items.length>1?` ×${g.items.length}`:''}<br><small class="muted">${g.items.map(e=>esc(fmtBs(e.date,state.settings.lang))).join(' · ')}</small></span><b>Rs ${fmtRs(g.total)}</b></div>`).join('')}</div>`:''}`;
}
function categoryFrequency(cycle){
  const freq={};
  (cycle.entries||[]).forEach(e=>{ if(e.kind==='daily'&&e.categoryId) freq[e.categoryId]=(freq[e.categoryId]||0)+1; });
  return freq;
}
function sortedCategoriesByFrequency(cycle){
  const freq=categoryFrequency(cycle);
  return (cycle.fixed||[]).slice().sort((a,b)=>(freq[b.id]||0)-(freq[a.id]||0));
}
function barChart(rows){
  const max=Math.max(1,...rows.map(r=>r.value));
  return rows.map(r=>`<div class="chart-row"><span class="chart-label">${esc(r.label)}</span>
    <span class="chart-track"><span class="chart-bar" style="width:${Math.round(r.value/max*100)}%"></span></span>
    <span class="chart-value">Rs ${fmtRs(r.value)}${r.note?` <span class="muted">${esc(r.note)}</span>`:''}</span></div>`).join('');
}
function columnChart(rows){
  const max=Math.max(1,...rows.map(r=>r.value));
  return `<div class="col-chart">${rows.map(r=>`<div class="col-wrap" data-bar-date="${esc(r.date||'')}" data-bar-month="${esc(r.monthKey||'')}" title="${esc(r.label)} Rs ${fmtRs(r.value)}">
    <div class="col-value">${r.value?fmtRs(r.value):''}</div>
    <div class="col-bar" style="height:${Math.max(2,Math.round(r.value/max*100))}%"></div>
    <div class="col-label">${esc(r.label)}</div></div>`).join('')}</div>`;
}
function t(){ return STR[state.settings.lang] || STR.en; }
function fmtRs(n){ return Math.abs(n).toLocaleString('en-IN'); }
function fmtMoney(n){ if(typeof state!=='undefined'&&state.settings&&state.settings.hideBalances) return 'Rs ••••';
  return 'Rs '+(n<0?'−':'')+fmtRs(n); }
function esc(s){ return String(s??'').replace(/[&<>"']/g, c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }


// Paste-a-message parsing (from expense-tracker): manual paste only, parsed
// on-device, always shown for review before saving. Never reads SMS/email.
function normalizeDigits(str){
  return String(str||'').replace(/[०-९]/g,d=>String('०१२३४५६७८९'.indexOf(d)));
}
function isValidIsoDate(iso){
  const m=String(iso||'').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if(!m) return false;
  const y=+m[1], mo=+m[2], d=+m[3];
  if(mo<1||mo>12||d<1||d>31) return false;
  const dt=new Date(Date.UTC(y,mo-1,d));
  return dt.getUTCFullYear()===y && dt.getUTCMonth()===mo-1 && dt.getUTCDate()===d;
}
function extractValidDate(raw){
  let dm=raw.match(/\b(20\d{2})[-/](\d{1,2})[-/](\d{1,2})\b/);
  if(dm){ const d=`${dm[1]}-${dm[2].padStart(2,'0')}-${dm[3].padStart(2,'0')}`; if(isValidIsoDate(d)) return d; }
  dm=raw.match(/\b(20\d{2})(\d{2})(\d{2})\b/);
  if(dm){ const d=`${dm[1]}-${dm[2]}-${dm[3]}`; if(isValidIsoDate(d)) return d; }
  dm=raw.match(/\b(\d{1,2})[-/](\d{1,2})[-/](20\d{2})\b/);
  if(dm){ const d=`${dm[3]}-${dm[2].padStart(2,'0')}-${dm[1].padStart(2,'0')}`; if(isValidIsoDate(d)) return d; }
  dm=raw.match(/\b(\d{1,2})[ -](Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*[ -](20\d{2})\b/i);
  if(dm){ const mon=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'].indexOf(dm[2].slice(0,3).toLowerCase())+1;
    const d=`${dm[3]}-${String(mon).padStart(2,'0')}-${dm[1].padStart(2,'0')}`; if(isValidIsoDate(d)) return d; }
  return '';
}
function matchAccountByProvider(provider, accounts){
  if(!provider) return null;
  const pn=provider.toLowerCase();
  return (accounts||[]).find(a=>{ if(!a.name) return false;
      const an=a.name.toLowerCase();
      return an===pn || (an.length>=3 && (pn.includes(an)||an.includes(pn))); })
    || (accounts||[]).find(a=>provider==='Bank' && a.type==='bank') || null;
}
function amountOf(str){ const m=normalizeDigits(str).match(/([0-9][0-9,]*(?:\.[0-9]{1,2})?)/);
  return m?Math.round(parseFloat(m[1].replace(/,/g,''))):0; }
function parsePaymentMessage(text, accounts){
  const raw=normalizeDigits(text).trim(); if(!raw) return null;
  const low=raw.toLowerCase();
  const providers=[['esewa','eSewa'],['khalti','Khalti'],['fonepay','FonePay'],['ime pay','IME Pay'],['connectips','connectIPS'],['nabil','Nabil Bank'],['global ime','Global IME Bank'],['nic asia','NIC Asia'],['himalayan bank','Himalayan Bank'],['everest bank','Everest Bank'],['siddhartha','Siddhartha Bank'],['machhapuchchhre','Machhapuchchhre Bank'],['prabhu bank','Prabhu Bank'],['kumari bank','Kumari Bank'],['laxmi sunrise','Laxmi Sunrise'],['sanima','Sanima Bank'],['prime bank','Prime Bank'],['bank','Bank']];
  const provider=(providers.find(([k])=>low.includes(k))||[])[1]||'';
  // Strip balance clauses (both "balance is Rs X" and "Rs X is your balance") before matching transaction amount.
  const amtSource=raw
    .replace(/(?:(?:your|avl\.?|available|closing|current|total|new|ac(?:count)?)\s+)*bal(?:ance)?\s*(?:is|of|:)?\s*(?:npr|inr|rs\.?|रु|₹)?\s*[0-9][0-9,]*(?:\.[0-9]{1,2})?/gi,' ')
    .replace(/(?:npr|inr|rs\.?|रु|₹)?\s*[0-9][0-9,]*(?:\.[0-9]{1,2})?\s*(?:is\s+(?:your\s+)?(?:avl\.?|available|closing|current|new)?\s*bal(?:ance)?)/gi,' ');
  const amountPatterns=[
    /(?:debited|credited|paid|payment of|received|deposited|withdrawn|transferred|sent|purchase of|amount)(?:\s+by|\s+of)?[:\s]*(?:npr|inr|rs\.?|रु|₹)?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i,
    /(npr|inr|rs\.?|रु|₹)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i,
    /([0-9][0-9,]*(?:\.[0-9]{1,2})?)\s*(npr|inr|rs\.?|रु|₹)/i];
  let amount=0, currency='NPR';
  for(let pi=0;pi<amountPatterns.length;pi++){
    const m=amtSource.match(amountPatterns[pi]);
    if(m){
      const num=pi===1?m[2]:m[1];
      const sym=(pi===1?m[1]:pi===2?m[2]:m[0])||'';
      const parsed=Math.round(parseFloat(String(num).replace(/,/g,'')));
      if(parsed>0){ amount=parsed; if(/₹|\binr\b/i.test(sym)) currency='INR'; break; }
    }
  }
  if(!amount){ const nums=[...amtSource.matchAll(/([0-9]{1,3}(?:,[0-9]{3})+\.[0-9]{2})/g)].map(m=>amountOf(m[1])); if(nums.length) amount=Math.max(...nums); }
  if(!amount) return null;
  const noParens=raw.replace(/\([^)]*\)/g,' ');
  const isDebit=/\b(debited|paid to|payment to|payment of|withdrawn|transferred to|sent to|purchase at|purchase of)\b/i.test(noParens);
  const income=!isDebit && /\b(credited|received|deposited|salary|cashback\s+(?:credited|received)|refund\s+(?:processed|credited|received))\b/i.test(noParens);
  let label='';
  const merchantPatterns=[
    /(?:paid to|payment to|transferred to|sent to|purchase at|at|to)\s+([A-Za-z0-9][A-Za-z0-9 &.'-]{1,48}?)(?:\s+(?:on|via|using|ref|txn|transaction|date)\b|[.,;(]|$)/i,
    /(?:received from|credited from|from)\s+([A-Za-z0-9][A-Za-z0-9 &.'-]{1,48}?)(?:\s+(?:on|via|using|ref|txn|transaction|date)\b|[.,;(]|$)/i,
    /(?:for)\s+([A-Za-z0-9][A-Za-z0-9 &.'-]{1,48}?)(?:\s+(?:on|via|using|ref|txn|transaction|date)\b|[.,;(]|$)/i];
  for(const re of merchantPatterns){ const m=noParens.match(re); if(m && !/^(your|the|a|an)$/i.test(m[1].trim())){ label=m[1].trim(); break; } }
  if(!label) label=provider ? provider+(income?' received':' payment') : (income?'Money received':'Payment');
  const date=extractValidDate(raw);
  const catRules=[['internet',['internet','worldlink','vianet','dishhome','subisu','ntc fiber']],['electricity',['electricity','nea','bijuli']],['recharge',['recharge','ntc','ncell','topup','top-up']],['gym',['gym','fitness']],['hostel',['rent','hostel','room']],['mess',['mess','food','restaurant','khaja']],['transport',['bus','transport','pathao','indrive','taxi']],['books',['book','notes','stationery']],['form',['exam form','form fee','lok sewa']]];
  const cat=(catRules.find(([,keys])=>keys.some(k=>low.includes(k)))||[])[0]||'';
  const acc=matchAccountByProvider(provider, accounts);
  const originalAmount=amount;
  return {kind:income?'extra_in':'daily',amount:toNpr(originalAmount,currency),label,provider,accountId:acc?acc.id:null,
          date:date||null,categoryKey:cat,currency,originalAmount};
}
function subscriptionStatus(sub, today){
  const days=diffDays(sub.nextDue, today||todayIso());
  return {days, overdue:days<0, dueSoon:days>=0&&days<=7,
          monthly:Math.ceil(sub.amount/Math.max(1,sub.everyMonths||1))};
}
function advanceSubscription(sub){
  return {...sub,nextDue:addBsMonths(sub.nextDue,sub.everyMonths||1),lastPaid:todayIso()};
}


// Receipt reading: PDF text layer or on-device OCR (Tesseract, vendored in
// vendor/ocr). Receipt content never leaves the phone.
function parseReceiptText(text, accounts){
  const raw=normalizeDigits(text).replace(/\r/g,'').replace(/(\d)[Oo](?=\d)/g,'$10').replace(/\bNPR\b/gi,'NPR'); if(!raw.trim()) return null;
  const lines=raw.split('\n').map(x=>x.trim()).filter(Boolean);
  const low=raw.toLowerCase();
  let amount=0, currency='NPR';
  const totalPatterns=[
    /(?:grand\s*total|net\s*total|total\s*amount|amount\s*due|balance\s*due|total\s*payable|payable\s*amount)\D{0,24}?(npr|inr|rs\.?|रु|₹)?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i,
    /(?:^|\n)\s*total(?!\s+(?:items?|qty|quantity|count|units?|pcs|discount|tax|vat|saving))\D{0,24}?(npr|inr|rs\.?|रु|₹)?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i,
    /(?:paid|payment)\D{0,24}?(inr|npr|rs\.?|रु|₹|s)?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i];
  for(const re of totalPatterns){
    const m=raw.match(re);
    if(m){
      const parsed=amountOf(m[2]);
      if(parsed>0){ amount=parsed; if(m[1]&&/₹|\binr\b/i.test(m[1])) currency='INR'; break; }
    }
  }
  if(!amount){
    const hits=[...raw.matchAll(/(npr|inr|rs\.?|रु|₹)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/gi)]
      .map(m=>({sym:m[1],val:amountOf(m[2])})).filter(x=>x.val>0);
    if(hits.length){
      const best=hits.sort((a,b)=>b.val-a.val)[0];
      amount=best.val;
      if(/₹|\binr\b/i.test(best.sym)) currency='INR';
    }
  }
  if(!amount){ const nums=[...raw.matchAll(/([0-9]{1,3}(?:,[0-9]{3})+\.[0-9]{2})/g)].map(m=>amountOf(m[1])); if(nums.length) amount=Math.max(...nums); }
  if(!amount) return null;
  const date=extractValidDate(raw);
  const skip=/^(tax\s*invoice|invoice|receipt|bill|cash\s*memo|pan|vat|date|time|tel|phone|address|www\.|http|transaction\s*report|charge\s*amount|npr\s*[0-9]|inr\s*[0-9])/i;
  let merchant=(lines.find(l=>l.length>=3 && !skip.test(l) && /[A-Za-z]/.test(l) && !/total|amount|paid/i.test(l))||'').replace(/^[^A-Za-z0-9]+/,'').slice(0,60);
  const catRules=[
    ['internet',['internet','worldlink','vianet','dishhome','subisu','fiber']],
    ['electricity',['electricity','nea','bijuli','electric','nepal electricity']],
    ['household',['household','gas cylinder','lpg','khanepani','water supply']],
    ['recharge',['recharge','ntc','ncell','topup','top-up','mobile']],
    ['gym',['gym','fitness']],
    ['hostel',['rent','hostel','room rent','landlord']],
    ['mess',['mess','restaurant','cafe','coffee','khaja','food','hotel','bakery','pizza','burger','momo']],
    ['transport',['bus','transport','pathao','indrive','taxi','petrol','diesel','fuel','gas station']],
    ['books',['book','notes','stationery','photocopy','printing']],
    ['form',['exam form','form fee','lok sewa','application fee']],
    ['groceries',['kirana','grocery','supermarket','mart','store','vegetable','fruits']],
    ['health',['pharmacy','medical','hospital','clinic','medicine','health']],
    ['clothing',['clothing','fashion','garment','shoes','boutique']],
    ['electronics',['electronics','mobile shop','computer','laptop','gadget']]];
  const cat=(catRules.find(([,keys])=>keys.some(k=>low.includes(k)))||[])[0]||'';
  const provider=/e\s?sewa|eseva/i.test(raw)?'eSewa':/khalti/i.test(raw)?'Khalti':
    /fonepay/i.test(raw)?'FonePay':/ime\s*pay/i.test(raw)?'IME Pay':/nabil/i.test(raw)?'Nabil Bank':/\bbank\b/i.test(raw)?'Bank':'';
  const acc=matchAccountByProvider(provider, accounts);
  const originalAmount=amount;
  return {kind:'daily',amount:toNpr(originalAmount,currency),label:merchant||(cat?cat[0].toUpperCase()+cat.slice(1):'Receipt'),
          date:date||null,categoryKey:cat,provider,accountId:acc?acc.id:null,
          currency,originalAmount,receiptText:raw.slice(0,2000)};
}
async function extractPdfText(arrayBuffer){
  const bytes=new Uint8Array(arrayBuffer);
  const latin=new TextDecoder('iso-8859-1').decode(bytes);
  const chunks=[];
  const streamRe=/stream\r?\n([\s\S]*?)\r?\nendstream/g; let m;
  while((m=streamRe.exec(latin))){
    const start=m.index+m[0].indexOf(m[1]);
    const raw=bytes.slice(start,start+m[1].length);
    let decoded=null;
    for(const fmt of ['deflate','deflate-raw']){
      try{ const ds=new DecompressionStream(fmt);
        decoded=await new Response(new Blob([raw]).stream().pipeThrough(ds)).text(); break;
      }catch(e){}
    }
    chunks.push(decoded||m[1]);
  }
  if(!chunks.length) chunks.push(latin);
  const out=[];
  for(const chunk of chunks){
    for(const tm of chunk.matchAll(/\((?:\\.|[^\\)])*\)\s*Tj/g))
      out.push(tm[0].replace(/\s*Tj$/,'').slice(1,-1).replace(/\\([()\\])/g,'$1').replace(/\\n/g,'\n'));
    for(const tm of chunk.matchAll(/\[((?:\\.|[^\]])*)\]\s*TJ/g)){
      const parts=[...tm[1].matchAll(/\((?:\\.|[^\\)])*\)/g)]
        .map(x=>x[0].slice(1,-1).replace(/\\([()\\])/g,'$1'));
      if(parts.length) out.push(parts.join(''));
    }
    for(const tm of chunk.matchAll(/<([0-9A-Fa-f\s]{4,})>\s*Tj/g)){
      const hex=tm[1].replace(/\s/g,''); let str='';
      for(let i=0;i+1<hex.length;i+=2) str+=String.fromCharCode(parseInt(hex.slice(i,i+2),16));
      if(str.trim()) out.push(str);
    }
  }
  return out.join('\n');
}
function loadOcrScript(){
  if(window.Tesseract) return Promise.resolve();
  return new Promise((resolve,reject)=>{
    const sc=document.createElement('script'); sc.src='vendor/ocr/tesseract.min.js';
    sc.onload=resolve; sc.onerror=reject; document.head.appendChild(sc);
  });
}
async function prepareNativeReceipt(file){ try{ const d=await new Promise((res,rej)=>{const r=new FileReader();r.onload=()=>res(r.result);r.onerror=rej;r.readAsDataURL(file);});
  const prep=AndroidBridge.prepareReceiptImage(String(d).split(',')[1]||''); return prep?'data:image/jpeg;base64,'+prep:null; }catch(e){ return null; } }
async function ocrReceiptImage(file, preparedDataUrl){
  // Native Android preprocessing (when available) downscales/grayscales the
  // screenshot before Tesseract, avoiding the WebView renderer OOM crash.
  // Fallback canvas path is capped and uses contrast stretch, not hard
  // thresholding (which destroyed blue bank-app text).
  let sourceUrl=preparedDataUrl||'';
  if(!sourceUrl && window.AndroidBridge && AndroidBridge.prepareReceiptImage){
    try{
      const dataUrl=await new Promise((res,rej)=>{ const r=new FileReader();
        r.onload=()=>res(r.result); r.onerror=rej; r.readAsDataURL(file); });
      const prepared=AndroidBridge.prepareReceiptImage(String(dataUrl).split(',')[1]||'');
      if(prepared) sourceUrl='data:image/jpeg;base64,'+prepared;
    }catch(e){}
  }
  const url=sourceUrl||URL.createObjectURL(file);
  let worker=null;
  try{
    const img=await new Promise((res,rej)=>{ const i=new Image();
      i.onload=()=>res(i); i.onerror=rej; i.src=url; });
    const scale=Math.min(1,1400/Math.max(img.width,img.height));
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(img.width*scale));
    canvas.height=Math.max(1,Math.round(img.height*scale));
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    ctx.fillStyle='#fff'; ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(img,0,0,canvas.width,canvas.height);
    if(!sourceUrl){
      const data=ctx.getImageData(0,0,canvas.width,canvas.height);
      for(let i=0;i<data.data.length;i+=4){
        let g=0.299*data.data[i]+0.587*data.data[i+1]+0.114*data.data[i+2];
        g=Math.max(0,Math.min(255,(g-128)*1.25+128));
        data.data[i]=data.data[i+1]=data.data[i+2]=g;
      }
      ctx.putImageData(data,0,0);
    }
    await loadOcrScript();
    worker=await window.Tesseract.createWorker('eng',1,{
      workerPath:'vendor/ocr/worker.min.js', corePath:'vendor/ocr',
      langPath:'vendor/ocr', workerBlobURL:false, cacheMethod:'none'});
    try{ await worker.setParameters({tessedit_pageseg_mode:'3'}); }catch(e){}
    const recognize=worker.recognize(canvas);
    const timeout=new Promise((_,rej)=>setTimeout(()=>rej(new Error('ocr-timeout')),45000));
    const r=await Promise.race([recognize,timeout]);
    let txt=(r&&r.data&&r.data.text)||'';
    if(!parseReceiptText(txt,state.accounts)){
      try{ await worker.setParameters({tessedit_pageseg_mode:'11'});
        const r2=await worker.recognize(canvas);
        const t2=(r2&&r2.data&&r2.data.text)||'';
        if(parseReceiptText(t2,state.accounts)) txt=t2;
      }catch(e){}
    }
    canvas.width=0; canvas.height=0;
    return txt;
  } finally {
    if(worker) { try{ await worker.terminate(); }catch(e){} }
    if(!sourceUrl) URL.revokeObjectURL(url);
  }
}


// Chat-style expense entry: "bought gas cylinder Rs 2060 and ate sandwich
// and espresso Rs 375" -> separate items with suggested categories.
// Parsed on-device; user reviews the preview before anything is added.
const CHAT_CATEGORIES=[
  ['household','Household',['gas cylinder','lpg','cylinder','household','kitchen','utensil','cleaning','detergent','soap','toothpaste']],
  ['mess','Mess / food',['sandwich','espresso','coffee','chiya','tea','khaja','momo','pizza','burger','restaurant','cafe','food','lunch','dinner','breakfast','mess','hotel','bakery','juice','cold drink']],
  ['groceries','Groceries',['kirana','grocery','groceries','rice','dal','vegetable','fruits','milk','egg','supermarket','mart']],
  ['internet','Internet',['internet','worldlink','vianet','dishhome','subisu','fiber']],
  ['electricity','Electricity',['electricity','bijuli','nea bill','electric bill']],
  ['water','Water',['water jar','drinking water','water bill']],
  ['recharge','Mobile recharge',['recharge','ntc','ncell','topup','top-up']],
  ['gym','Gym',['gym','fitness']],
  ['hostel','Hostel / room rent',['hostel','room rent','rent','landlord']],
  ['transport','Transport',['bus','taxi','pathao','indrive','transport','petrol','diesel','fuel','car','driving','licence','license','vehicle','bike','scooter','parking']],
  ['books','Books / notes',['book','notes','stationery','photocopy','printing']],
  ['form','Exam form reserve',['exam form','form fee','lok sewa form','application fee']],
  ['health','Health',['pharmacy','medicine','hospital','clinic','medical']],
  ['clothing','Clothing',['clothes','clothing','shirt','pant','shoes','jacket','fashion']],
  ['electronics','Electronics',['mobile phone','laptop','computer','charger','earphone','electronics']],
  ['coaching','Coaching / tuition',['coaching','tuition','course fee']],
];
function chatCategoryFor(label){
  const low=label.toLowerCase();
  const found=CHAT_CATEGORIES.find(([, ,keys])=>keys.some(k=>low.includes(k)));
  return found?{key:found[0],name:found[1]}:{key:'',name:''};
}
function cleanChatLabel(raw){
  let label=String(raw||'').toLowerCase().replace(/\s+and\s+/g,' & ')
    .replace(/\b(just|today|yesterday|tomorrow|please|i|we|my|the|a|an)\b/g,' ')
    .replace(/\b(bought|buy|ate|eat|had|paid|pay|spent|spend|got|took|ordered|purchased|gave|costs?|costing|for|on|at|to|via|using|with|from|and|ani|ra)\b/g,' ')
    .replace(/\b(esewa|khalti|fonepay|cash|bank)\b/g,' ')
    .replace(/[^a-z0-9\u0900-\u097F /&-]/gi,' ')
    .replace(/\s+/g,' ').trim();
  if(!label) label='Expense';
  return label.replace(/\b\w/g,c=>c.toUpperCase());
}
function parseChatExpenses(text, accounts, categories, today){
  const raw=normalizeDigits(text).trim(); if(!raw) return [];
  const extractedDate=extractValidDate(raw);
  // Mask dates (2026-12-07, 07/12/2026) and times (10:30, 7:45 pm) with spaces of the same length
  // so indices stay aligned with raw and dates/times are never turned into fake expenses.
  const masked=raw
    .replace(/\b20\d{2}[-/]\d{1,2}[-/]\d{1,2}\b/g,m=>' '.repeat(m.length))
    .replace(/\b\d{1,2}[-/]\d{1,2}[-/]20\d{2}\b/g,m=>' '.repeat(m.length))
    .replace(/\b\d{1,2}:\d{2}(?:\s*(?:am|pm))?\b/gi,m=>' '.repeat(m.length));
  const amountRe=/(₹|rs\.?|npr|inr)?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)\s*(k|rs\.?|npr|inr|₹)?/gi;
  const durations=[...masked.matchAll(/(\d+)\s*(months?|mahina|years?|barsa)\b/gi)]
    .map(d=>({index:d.index,months:parseInt(d[1],10)*(/year|barsa/i.test(d[2])?12:1)}));
  const unitAfterRe=/^\s*(?:months?|mahina|years?|barsa|days?|din|hrs?|hours?|mins?|minutes?|kg|kilo|gms?|grams?|g|ml|ltr|litres?|liters?|l|pkts?|packs?|packets?|dozen|doz|pcs?|pieces?)\b/i;
  const matches=[...masked.matchAll(amountRe)].filter(m=>{
    const before=masked.slice(Math.max(0,m.index-12),m.index).toLowerCase();
    const after=masked.slice(m.index+m[0].length,m.index+m[0].length+16).toLowerCase();
    if(/(20\d{2}[-/]?)$/.test(before.trim())) return false;
    const hasCurrency=!!(m[1]||(m[3]&&!/^k$/i.test(m[3])));
    // "3 months", "200g", "1.5L", "2 packets" are durations/quantities, not money
    if(!hasCurrency && unitAfterRe.test(after)) return false;
    return true;
  });
  if(!matches.length) return [];
  const date=/yesterday|hijo/i.test(raw)?addDays(today||todayIso(),-1):(extractedDate||(today||todayIso()));
  const out=[];
  matches.forEach((m,i)=>{
    const prevEnd=i?matches[i-1].index+matches[i-1][0].length:0;
    let descriptor=masked.slice(prevEnd,m.index);
    // Amount-first form: "Rs 375 sandwich and espresso"
    if(cleanChatLabel(descriptor)==='Expense'){
      const nextStart=i+1<matches.length?matches[i+1].index:masked.length;
      descriptor=masked.slice(m.index+m[0].length,nextStart)
        .replace(/\b(and|ani|ra)\b.*$/i,'');
    }
    const label=cleanChatLabel(descriptor);
    let originalAmount=Math.round(parseFloat(m[2].replace(/,/g,''))*(m[3]&&m[3].toLowerCase()==='k'?1000:1));
    const currency=/₹|inr/i.test((m[1]||'')+(m[3]||''))?'INR':'NPR';
    const amount=toNpr(originalAmount,currency);
    const cat=chatCategoryFor(label+' '+descriptor);
    const existing=(categories||[]).find(f=>{
      const n=f.name.toLowerCase();
      return cat.key && (n.includes(cat.key)||n===cat.name.toLowerCase()
        ||(cat.key==='mess'&&/mess|food|खाना/.test(n))
        ||(cat.key==='hostel'&&/hostel|rent|भाडा/.test(n))
        ||(cat.key==='form'&&/form/.test(n))
        ||(cat.key==='recharge'&&/recharge/.test(n)));
    });
    const provider=/esewa/i.test(descriptor)?'eSewa':/khalti/i.test(descriptor)?'Khalti':
      /bank/i.test(descriptor)?'Bank':'Cash';
    const acc=(accounts||[]).find(a=>a.name.toLowerCase()===provider.toLowerCase())
      ||(accounts||[]).find(a=>a.name.toLowerCase()==='cash')||null;
    const income=/\b(received|salary|income|refund|cashback)\b/i.test(descriptor);
    const dur=durations.find(d=>d.index>m.index
      && (i+1>=matches.length || d.index<matches[i+1].index));
    if(amount>0) out.push({kind:income?'extra_in':'daily',label,amount,originalAmount,
      currency,date,categoryKey:cat.key,categoryName:cat.name,
      prepaidMonths:dur&&dur.months>1?dur.months:0,
      categoryId:existing?existing.id:null,accountId:acc?acc.id:null});
  });
  return out;
}
function suggestedCategoryOptions(cycle){
  return `<option value="create:__new">+ Create new category…</option>`;
}
function openChatPreview(items){
  const cycle=activeCycle();
  const rows=items.map((it,i)=>{
    const createOpt=(!it.categoryId&&it.categoryName)
      ?`<option value="create:${esc(it.categoryName)}" selected>Create category: ${esc(it.categoryName)}</option>`:'';
    return `<div class="chat-item">
      <input autocomplete="off" type="text" data-chat-label="${i}" value="${esc(it.label)}" aria-label="Item">
      <div class="row">
        <input autocomplete="off" type="number" inputmode="numeric" min="1" data-chat-amount="${i}" value="${it.originalAmount}" aria-label="Amount">
        <select data-chat-currency="${i}" aria-label="Currency">
          <option value="NPR" ${it.currency==='NPR'?'selected':''}>NPR</option>
          <option value="INR" ${it.currency==='INR'?'selected':''}>₹ INR</option>
        </select>
      </div>
      <select data-chat-category="${i}" aria-label="Category">
        <option value="">Daily expense (no category)</option>${createOpt}${suggestedCategoryOptions(cycle)}
        ${cycle.fixed.map(f=>`<option value="${f.id}" ${it.categoryId===f.id?'selected':''}>${esc(f.name)}</option>`).join('')}
      </select>
      <input type="text" data-chat-newcat="${i}" placeholder="Write new category name" autocomplete="off" hidden>
      ${it.prepaidMonths?`<div class="row"><label style="flex:1">Prepaid months<input autocomplete="off" type="number" min="2" max="24" data-chat-months="${i}" value="${it.prepaidMonths}"></label><p class="muted" style="flex:1">Rs ${fmtRs(Math.ceil(it.amount/it.prepaidMonths))}/month · starts ${esc(fmtBs(it.date,state.settings.lang))}</p></div>`:''}
      <div class="form-grid">
      <select data-chat-account="${i}" aria-label="Account">
        <option value="">No account</option>
        ${state.accounts.filter(a=>!a.archived).map(a=>`<option value="${a.id}" ${it.accountId===a.id?'selected':''}>${esc(a.name)}</option>`).join('')}
      </select>
      ${isFamily()?`<select data-chat-member="${i}" aria-label="For whom"><option value="">For whom? No tag</option>${MEMBERS.map(m=>`<option value="${m}">${m}</option>`).join('')}</select>`:'<span></span>'}
      </div>
    </div>`;
  }).join('');
  openModal(`<h2>Add these expenses?</h2>
    <p class="muted">Check item, amount and category. New categories are created only for this cycle.</p>
    ${rows}
    <div class="row" style="margin-top:16px">
      <button class="btn secondary" type="button" id="chatCancel">${esc(t().cancel)}</button>
      <button class="btn" type="button" id="chatAddAll">Add ${items.length} item${items.length>1?'s':''}</button>
    </div>`);
  document.querySelectorAll('[data-chat-category]').forEach(sel=>sel.onchange=()=>{
    const inp=document.querySelector(`[data-chat-newcat="${sel.dataset.chatCategory}"]`);
    if(inp){ inp.hidden=sel.value!=='create:__new'; if(!inp.hidden) inp.focus({preventScroll:true}); }
  });
  $('#chatCancel').onclick=closeModal;
  $('#chatAddAll').onclick=()=>{
    const added=[]; const createdCats=new Set();
    items.forEach((it,i)=>{
      const originalAmount=parseInt(document.querySelector(`[data-chat-amount="${i}"]`).value,10);
      if(!originalAmount||originalAmount<=0) return;
      const currency=document.querySelector(`[data-chat-currency="${i}"]`).value;
      let categoryId=document.querySelector(`[data-chat-category="${i}"]`).value||null;
      if(categoryId&&categoryId.startsWith('create:')){
        let name=categoryId.slice(7);
        if(name==='__new') name=(document.querySelector(`[data-chat-newcat="${i}"]`).value||'').trim()||'Other';
        let cat=cycle.fixed.find(f=>f.name.toLowerCase()===name.toLowerCase());
        if(!cat){ cat={id:uid(),name,amount:0,recurring:false}; cycle.fixed.push(cat); createdCats.add(cat.id); }
        else if(createdCats.has(cat.id)) cat.amount+=toNpr(originalAmount,currency);
        categoryId=cat.id;
      }
      const monthsEl=document.querySelector(`[data-chat-months="${i}"]`);
      const prepaidMonths=monthsEl?parseInt(monthsEl.value,10)||0:0;
      if(prepaidMonths>1){
        let cat=cycle.fixed.find(f=>f.id===categoryId);
        if(!cat){
          const name=it.categoryName||document.querySelector(`[data-chat-label="${i}"]`).value.trim()||'Prepaid';
          cat={id:uid(),name,recurring:true}; cycle.fixed.push(cat);
        }
        const total=toNpr(originalAmount,currency);
        cat.amount=Math.ceil(total/prepaidMonths); cat.currency=currency; cat.originalAmount=originalAmount;
        cat.prepaid={id:(cat.prepaid&&cat.prepaid.id)||uid(),total,months:prepaidMonths,
          start:it.date,accountId:document.querySelector(`[data-chat-account="${i}"]`).value||null};
        added.push({prepaidCat:cat}); return;
      }
      const entry={id:uid(),createdAt:Date.now(),kind:it.kind,
        label:document.querySelector(`[data-chat-label="${i}"]`).value.trim()||it.label,
        amount:toNpr(originalAmount,currency),originalAmount,currency,date:it.date,
        categoryId:it.kind==='daily'?categoryId:null,
        member:(document.querySelector(`[data-chat-member="${i}"]`)||{}).value||null,
        accountId:document.querySelector(`[data-chat-account="${i}"]`).value||null};
      const tc=(entry.date<cycle.start?ensureCycleForDate(state,entry.date):state.cycles.find(c=>entry.date>=c.start&&entry.date<=c.end))||cycle;
      if(tc!==cycle && entry.categoryId){ const cat=cycle.fixed.find(f=>f.id===entry.categoryId); if(cat) entry.categoryId=categoryIdForCycle(tc,cat.name); }
      tc.entries.push(entry); added.push(entry);
    });
    added.forEach(entry=>{
      if(entry.kind!=='daily') return;
      const cat=cycle.fixed.find(f=>f.id===entry.categoryId);
      rectifySameItemEntries(state,entry.label,cat?cat.name:null,entry.member||null);
    });
    saveState(); closeModal(); render();
    toast(`Added ${added.length} expense${added.length>1?'s':''}`,t().undo,()=>{
      state.cycles.forEach(c=>{ c.entries=(c.entries||[]).filter(e=>!added.includes(e)); }); added.forEach(a=>{ if(a.prepaidCat){ a.prepaidCat.prepaid=null; } }); saveState(); render();
    });
  };
}

// ---------- Rendering ----------
const $ = sel => document.querySelector(sel);
function applyAccent(){ const raw=(state.settings&&state.settings.accent)||'#ea580c'; const c=(state.settings.theme==='dark'&&raw.toLowerCase()==='#292524')?'#a8a29e':raw; try{if(window.AndroidBridge&&AndroidBridge.setTheme)AndroidBridge.setTheme(state.settings.theme==='dark');}catch(_){} const r=document.documentElement.style; r.setProperty('--orange',c); r.setProperty('--green',c); r.setProperty('--accent',c); const dark=state.settings.theme==='dark'; r.setProperty('--bg',dark?'#1c1917':'color-mix(in srgb,'+c+' 7%,#fffdf8)'); r.setProperty('--surface2',dark?'#3a332e':'color-mix(in srgb,'+c+' 14%,white)'); r.setProperty('--border',dark?'#44403c':'color-mix(in srgb,'+c+' 22%,white)'); }
function applyPrivacyUi(){
  const hidden=Boolean(state.settings&&state.settings.hideAmounts);
  document.body.classList.toggle('hide-amounts',hidden);
  const eye=$('#eyeBtn');
  if(eye){
    eye.setAttribute('aria-pressed',hidden?'true':'false');
    eye.setAttribute('aria-label',hidden?'Show amounts':'Hide amounts');
    eye.innerHTML=hidden
      ?'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.94 10.94 0 0 1 12 20c-7 0-11-8-11-8a21.77 21.77 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a21.8 21.8 0 0 1-2.16 3.19"/><path d="M14.12 14.12a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>'
      :'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>';
  }
}
function render(){ document.body.classList.remove('kb-open'); const _scr=document.getElementById('shopCheckoutRoot'); if(_scr)_scr.innerHTML=''; applyAccent(); applyPrivacyUi();
  document.documentElement.lang = state.settings.lang;
  document.documentElement.dataset.theme = state.settings.theme;
  $('#brandSub').textContent = t().sub;
  $('#footerNote').textContent = t().footer;
  $('#langBtn').textContent = state.settings.lang==='ne' ? 'EN' : 'नेपाली';
  const cycle = activeCycle();
  const banner = $('#demoBanner');
  if(cycle && cycle.demo){
    banner.hidden = false;
    banner.innerHTML = `<span>${esc(t().demoBanner)}</span><button class="btn small secondary" id="demoDelBtn" type="button">${esc(t().demoDelete)}</button>`;
    $('#demoDelBtn').onclick = deleteDemo;
  } else banner.hidden = true;
  const navIcon=k=>({
    home:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9.5"/></svg>',
    list:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/></svg>',
    history:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3v18h18"/><path d="M7 15l4-4 4 3 5-6"/></svg>',
    money:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="5" width="20" height="14" rx="3"/><path d="M2 10h20"/></svg>',
    cycle:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="17" rx="3"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>'
  }[k]||'');
  const navItems=[['home',t().home],['list',state.settings.lang==='ne'?'लिस्ट':'List'],['history',t().history],['money',t().money],['cycle',t().cycle]];
  const nav = $('#bottomNav');
  if(!cycle && view!=='settings'){ if(state.cycles.length){ nav.innerHTML=navItems.map(([v,label])=>`<button type="button" data-view="${v}" class="${view===v?'active':''}">${navIcon(v)}<span>${esc(label)}</span></button>`).join(''); nav.querySelectorAll('button').forEach(b=>b.onclick=()=>{ if(b.dataset.view==='home'||b.dataset.view==='list'){view=b.dataset.view;render();} else { const last=state.cycles[state.cycles.length-1]; state.activeCycleId=last.id; saveState(); view=b.dataset.view; render(); } }); } else nav.innerHTML=''; if(view==='list') renderList(); else renderOnboarding(); return; }
  if(!cycle){ nav.innerHTML='<button type="button" id="navHome">'+navIcon('home')+'<span>'+esc(t().home)+'</span></button>'; const nh=$('#navHome'); if(nh)nh.onclick=()=>{view='home';render();}; renderSettings(); return; }
  nav.innerHTML = navItems.map(([v,label])=>`<button type="button" data-view="${v}" class="${view===v?'active':''}">${navIcon(v)}<span>${esc(label)}</span></button>`).join('');
  nav.querySelectorAll('button').forEach(b=>b.onclick=()=>{ document.querySelectorAll('.swipe-wrap,.swipe-ghost').forEach(el=>el.remove()); const a=$('#app'); if(a){a.style.transform='';a.classList.remove('swiping');} view=b.dataset.view; render(); window.scrollTo(0,0); });
  ({home:renderHome,list:renderList,history:renderHistory,money:renderMoney,cycle:renderCycle,settings:renderSettings}[view]||renderHome)();
}

function renderOnboarding(prefill){
  const s = t(), today = todayIso();
  if(!prefill) prefill = newCyclePrefill(state, today);
  const fixed = (prefill && prefill.fixed) || [s.hostel,s.mess,s.internet,s.electricity,s.gym,s.water,s.recharge,s.formFee]
    .map(name=>({name,amount:''}));
  $('#app').innerHTML = `
    <section class="hero"><h1>${esc(s.onbTitle)}</h1><p class="muted">${esc(s.onbSub)}</p></section>
    <form id="onbForm" class="card">
      <label for="onbMode">Mode</label>
      <select id="onbMode"><option value="student" ${state.settings.mode!=='family'?'selected':''}>Student / Lok Sewa</option><option value="family" ${state.settings.mode==='family'?'selected':''}>Family / household</option></select>
      <label for="onbAmount">${esc(s.amountReceived)} <span class="muted">(optional — leave blank to track expenses only)</span></label>
      <input autocomplete="off" id="onbAmount" type="number" inputmode="numeric" min="0" placeholder="20000 or leave blank" value="${prefill?prefill.initial:''}">
      <label for="onbInitialAccount">Money received in</label>
      <select id="onbInitialAccount"><option value="">No account</option>${accountOptions(prefill&&prefill.initialAccountId?prefill.initialAccountId:'bank')}</select>
      <label for="onbStart">${esc(s.startDate)} <span class="muted" id="onbStartBs"></span></label>
      <input autocomplete="off" id="onbStart" type="date" required value="${prefill?prefill.start:today}">
      <label for="onbEnd">${esc(s.endDate)} <span class="muted" id="onbEndBs"></span></label>
      <input autocomplete="off" id="onbEnd" type="date" required value="${prefill?prefill.end:endOfBsMonth(today)}">
      <label for="onbSavings">Save first goal (Rs, optional)</label>
      <input autocomplete="off" id="onbSavings" type="number" inputmode="numeric" min="0" placeholder="e.g. 2000" value="${prefill&&prefill.savingsGoal?prefill.savingsGoal:''}">
      <h3 style="margin-top:20px">${esc(s.fixedTitle)}</h3>
      <p class="muted">${esc(s.monthlyHint)}</p>
      ${fixed.map((f,i)=>`<label for="fx${i}">${esc(f.name)}</label><input autocomplete="off" id="fx${i}" data-fixed-name="${esc(f.name)}" ${f.carry?'data-carry="1"':''} ${f.prepaid?`data-prepaid="${esc(JSON.stringify(f.prepaid))}"`:''} type="number" inputmode="numeric" min="0" placeholder="0" value="${f.amount||''}">`).join('')}
      <div id="customFixedRows"></div>
      <button class="btn secondary block" id="addCategoryBtn" type="button" style="margin-top:12px">${esc(s.addCategory)}</button>
      <p id="onbError" class="muted" role="alert"></p>
      <div class="onb-actions"><button class="btn block" type="submit">${esc(s.start)}</button></div>
    </form>
    ${prefill?'':`<button class="btn secondary block" id="demoBtn" type="button" style="margin-top:12px">${esc(s.demoBtn)}</button>
    <p class="muted" style="text-align:center;margin-top:14px">${esc(s.privacy)}</p>`}`;
  const updBs = ()=>{
    $('#onbStartBs').textContent = '· ' + fmtBs($('#onbStart').value, state.settings.lang);
    $('#onbEndBs').textContent = '· ' + fmtBs($('#onbEnd').value, state.settings.lang);
  };
  $('#onbStart').onchange = ()=>{ $('#onbEnd').value = endOfBsMonth($('#onbStart').value); updBs(); };
  $('#onbEnd').onchange = updBs; updBs();
  const demoBtn = $('#demoBtn'); if(demoBtn) demoBtn.onclick = startDemo;
  $('#addCategoryBtn').onclick = ()=>{
    const row=document.createElement('div'); row.className='custom-fixed-row';
    row.innerHTML=`<label>${esc(s.categoryName)}</label>
      <div class="row"><input autocomplete="off" type="text" data-custom-name placeholder="e.g. Gym" style="flex:1">
      <input autocomplete="off" type="number" inputmode="numeric" min="0" placeholder="0" data-custom-amount style="flex:1"></div>`;
    $('#customFixedRows').appendChild(row); row.querySelector('[data-custom-name]').focus({preventScroll:true});
  };
  $('#onbForm').onsubmit = e=>{
    e.preventDefault(); state.settings.mode=$('#onbMode').value;
    const initial = parseInt($('#onbAmount').value,10)||0;
    const savingsGoal = Math.max(0,parseInt($('#onbSavings').value,10)||0);
    const start = $('#onbStart').value, end = $('#onbEnd').value;
    if(initial<0){ $('#onbError').textContent = s.invalidAmount; return; }
    if(!start || !end || diffDays(end,start)<0){ $('#onbError').textContent = s.invalidDates; return; }
    const fixedItems = [...document.querySelectorAll('[data-fixed-name]')]
      .map(inp=>({id:uid(),name:inp.dataset.fixedName,amount:parseInt(inp.value,10)||0,recurring:true,prepaid:inp.dataset.prepaid?JSON.parse(inp.dataset.prepaid):null,carry:!!inp.dataset.carry}))
      .concat([...document.querySelectorAll('.custom-fixed-row')].map(row=>({
        id:uid(),name:row.querySelector('[data-custom-name]').value.trim(),
        amount:parseInt(row.querySelector('[data-custom-amount]').value,10)||0,recurring:true,carry:true})))
      /* Carried and explicitly added categories survive with no budget;
         untouched first-time defaults (blank, not carried) are dropped. */
      .filter(f=>f.name && (f.amount>0 || f.carry))
      .map(({carry,...f})=>f);
    const cycle = {id:uid(),start,end,initial,savingsGoal,initialAccountId:initial>0?($('#onbInitialAccount').value||null):null,expenseOnly:initial===0,closedAt:null,demo:false,fixed:fixedItems,entries:[]};
    state.cycles.push(cycle); state.activeCycleId = cycle.id; view='home';
    saveState(); render(); toast(s.saved);
  };
}

function startDemo(){
  try{
    if(!localStorage.getItem('aaja-kati-pre-demo')){
      const snap=JSON.stringify(serializeState(state));
      localStorage.setItem('aaja-kati-pre-demo', snap);
      idbOpen().then(db=>{ const tx=db.transaction('kv','readwrite'); tx.objectStore('kv').put(snap,'pre-demo'); }).catch(()=>{});
    }
  }catch(e){ toast('Could not back up current data — demo cancelled'); return; }
  state.cycles = state.cycles.filter(c=>!c.demo); state.transfers=[]; state.udharo=[]; state.events=[]; state.agriculture=[]; state.shopping={items:[]}; state.shoppingHistory=[]; state.itemCatalog=[]; state.subscriptions=(state.subscriptions||[]).filter(x=>!x.demo);
  const today = todayIso(), s = t();
  // Spec worked example: 20,000 in, 11,000 fixed, 2,560 spent in first 7 days
  // of a 30-day cycle -> today's limit is exactly Rs 280.
  const spends = [420,350,380,300,410,340,360];
  const cycle = {id:uid(), start:addDays(today,-7), end:addDays(today,22), initial:20000,
    closedAt:null, demo:true,
    fixed:[{id:'demo-hostel',name:s.hostel,amount:9500},
           {id:'demo-internet',name:s.internet,amount:1000},
           {id:'demo-form',name:s.formFee,amount:500}],
    entries:spends.map((amt,i)=>({id:uid(),createdAt:Date.now(),kind:'daily',label:state.settings.lang==='ne'?'खाजा':'Khaja',amount:amt,accountId:'cash',date:addDays(today,-7+i)}))
      .concat([{id:uid(),createdAt:Date.now(),kind:'daily',label:s.internet,amount:800,categoryId:'demo-internet',accountId:'esewa',date:addDays(today,-3)}])};
  state.accounts=[{id:'cash',name:'Cash',type:'cash',openingBalance:5000,archived:false},{id:'bank',name:'Bank',type:'bank',openingBalance:20000,archived:false},{id:'esewa',name:'eSewa',type:'wallet',openingBalance:2000,archived:false},{id:'khalti',name:'Khalti',type:'wallet',openingBalance:1000,archived:false}];
  state.events=[{id:'demo-marriage',name:'Marriage',date:'2027-03-10',items:[
    {id:'demo-band',name:'Band baja',total:105000,payments:[{id:uid(),amount:5000,accountId:'bank',date:today}]},
    {id:'demo-tent',name:'Tent + DJ',total:50000,payments:[{id:uid(),amount:2000,accountId:'cash',date:today}]},
    {id:'demo-bus',name:'Bus booking',total:30000,payments:[{id:uid(),amount:5000,accountId:'bank',date:today}]},
    {id:'demo-video',name:'Videography',total:0,payments:[]},
    {id:'demo-car',name:'Car booking',total:0,payments:[]},
    {id:'demo-catering',name:'Catering',total:0,payments:[]},
    {id:'demo-bridal',name:'Bride / bridal',total:0,payments:[]}]}];
  state.subscriptions.push({id:'demo-sub-internet',demo:true,name:'Internet (Demo)',amount:1000,everyMonths:1,nextDue:addDays(today,5),accountId:'esewa',categoryId:'demo-internet'});
  state.cycles.push(cycle); state.activeCycleId = cycle.id; view='home';
  saveState(); render();
}
function deleteDemo(){
  try{ const pre=localStorage.getItem('aaja-kati-pre-demo'); if(pre){ const m=migrateState(JSON.parse(pre)); if(m){ state=m; localStorage.removeItem('aaja-kati-pre-demo'); view='home'; saveState(); render(); return; } } }catch(e){}
  state.cycles = state.cycles.filter(c=>!c.demo);
  state.events = state.events.filter(ev=>ev.id!=='demo-marriage');
  state.subscriptions=(state.subscriptions||[]).filter(x=>!x.demo);
  if(!activeCycle()) state.activeCycleId = state.cycles.length ? state.cycles[state.cycles.length-1].id : null;
  saveState(); render();
}

function categoryRows(cycle, editable){
  const s=t();
  const freq=categoryFrequency(cycle);
  const cats=categoryStats(cycle).sort((a,b)=>((freq[b.id]||0)-(freq[a.id]||0))||(b.spent-a.spent));
  if(!cats.length) return `<div class="empty">—</div>`;
  return cats.map(c=>{
    const noBudget=c.recurring===false||!c.budget;
    const pct=c.budget>0?Math.min(100,Math.round(c.spent/c.budget*100)):100;
    return `<div class="cat-row">
      <div class="cat-head"><strong>${esc(c.name)}</strong>
        <span class="${!noBudget&&c.remaining<0?'neg':''}">${noBudget?'No budget set':`${esc(s.remaining)} Rs ${c.remaining<0?'−':''}${fmtRs(c.remaining)}${c.remaining<0?' · '+esc(s.overBudget):''}`}</span></div>
      ${noBudget?'':`<div class="progress"><div class="${c.remaining<0?'over':''}" style="width:${pct}%"></div></div>`}
      <div class="cat-sub"><span>${esc(s.spent)} <b>Rs ${fmtRs(c.spent)}</b>${noBudget?'':` / ${esc(s.budget)} <b>${c.currency==='INR'?`₹${fmtRs(c.originalAmount)} (Rs ${fmtRs(c.budget)})`:`Rs ${fmtRs(c.budget)}`}</b>`}${c.prepaid?`<br><span class="muted">Prepaid Rs ${fmtRs(c.prepaid.total)} / ${c.prepaid.months} months · until ${esc(fmtBs(c.prepaidUntil,state.settings.lang))}</span>`:''}</span>
        <span class="cat-actions"><button type="button" class="btn small" data-log-cat="${c.id}">${esc(s.logSpend)}</button>
        ${editable?`<button type="button" data-edit-fixed="${c.id}" aria-label="${esc(s.edit)}">✎</button>
        <button type="button" data-del-fixed="${c.id}" aria-label="${esc(s.delete)}">✕</button>`:''}</span></div>
    </div>`;}).join('');
}
function bindCategoryButtons(cycle){
  document.querySelectorAll('[data-log-cat]').forEach(b=>b.onclick=()=>{
    const c=cycle.fixed.find(x=>x.id===b.dataset.logCat);
    if(c) openEntryModal({kind:'daily',label:c.name,amount:'',categoryId:c.id});
  });
  document.querySelectorAll('[data-edit-fixed]').forEach(b=>b.onclick=()=>{
    const f=cycle.fixed.find(x=>x.id===b.dataset.editFixed); if(f) openFixedModal(f);
  });
  document.querySelectorAll('[data-del-fixed]').forEach(b=>b.onclick=()=>{
    const idx=cycle.fixed.findIndex(x=>x.id===b.dataset.delFixed); if(idx<0) return;
    const target=cycle.fixed[idx];
    const linked=(cycle.entries||[]).filter(e=>e.kind==='daily'&&e.categoryId===target.id).length;
    const doDel=()=>{
      const [removed]=cycle.fixed.splice(idx,1); saveState(); render();
      toast(t().deleted,t().undo,()=>{ cycle.fixed.splice(idx,0,removed); saveState(); render(); });
    };
    if(linked>0){
      openConfirm(`Delete ${target.name}?`,`${linked} entr${linked===1?'y uses':'ies use'} this category. Deleting it moves them to unbudgeted daily spending (you can undo right after).`,t().delete,doDel,true);
    } else doDel();
  });
}
function groupSpendEntries(entries){
  const groups=new Map();
  entries.filter(e=>e.kind==='daily').forEach(e=>{
    const key=String(e.label||'—').trim().toLowerCase();
    if(!groups.has(key)) groups.set(key,{label:e.label||'—',categoryId:e.categoryId||null,member:e.member||null,items:[],total:0,latest:e.date});
    const g=groups.get(key); g.items.push(e); g.total+=e.amount; if(e.date>g.latest)g.latest=e.date;
  });
  groups.forEach(g=>g.items.sort((a,b)=>b.date.localeCompare(a.date)));
  return [...groups.values()].sort((a,b)=>b.latest.localeCompare(a.latest)||b.total-a.total);
}
function openSpendList(title, entries){
  const list=entries.filter(e=>e.kind==='daily');
  const groups=groupSpendEntries(list);
  const total=list.reduce((a,e)=>a+e.amount,0);
  openModal(`<h2>${esc(title)}</h2><p class="muted">${list.length} item(s) · Total Rs ${fmtRs(total)}</p>
  ${groups.length?groups.map((g,i)=>{const owner=cycleOfEntry(g.items[0]); const cat=g.categoryId&&owner?owner.fixed.find(f=>f.id===g.categoryId):null;
    const single=g.items.length===1;
    return `<div class="kv" data-group-toggle="${i}" ${single?`data-entry-row="${g.items[0].id}"`:''}><span>${esc(g.label)}${g.items.length>1?` <b>×${g.items.length}</b>`:''}${cat?` <span class="muted">· ${esc(cat.name)}</span>`:''}${g.member?` <span class="muted">· ${esc(g.member)}</span>`:''}<br><small class="muted">${g.items.length>1?'Tap to see dates':esc(fmtBs(g.items[0].date,state.settings.lang))+' · '+esc(fmtAd(g.items[0].date))}</small></span><span style="text-align:right"><b>Rs ${fmtRs(g.total)}</b></span></div>
    <div id="spendGroup${i}" hidden>${g.items.map(e=>`<div class="kv" data-entry-row="${e.id}" style="padding-left:14px"><span class="muted">${esc(fmtBs(e.date,state.settings.lang))} · ${esc(fmtAd(e.date))}</span><span><b>Rs ${fmtRs(e.amount)}</b></span></div>`).join('')}</div>`;}).join(''):'<div class="empty">Nothing spent yet</div>'}
  <button class="btn block" type="button" id="spendListClose" style="margin-top:16px">Close</button>`);
  document.querySelectorAll('#modalRoot [data-group-toggle]').forEach(b=>b.onclick=()=>{ const d=$('#spendGroup'+b.dataset.groupToggle); if(d) d.hidden=!d.hidden; });
  bindEntryButtons();
  $('#spendListClose').onclick=closeModal;
}
function glassIcon(kind){
  const paths={
    chat:'<path d="M21 11.5a8.5 8.5 0 0 1-12.4 7.5L3 21l2-5.6A8.5 8.5 0 1 1 21 11.5z" fill="currentColor"/><circle cx="8.5" cy="11.5" r="1.3" fill="#fff"/><circle cx="12.5" cy="11.5" r="1.3" fill="#fff"/><circle cx="16.5" cy="11.5" r="1.3" fill="#fff"/>',
    receipt:'<path d="M6 2h12v20l-2-1.5L14 22l-2-1.5L10 22l-2-1.5L6 22z" fill="currentColor"/><path d="M9 7h6M9 11h6M9 15h4" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/>',
    bolt:'<path d="M13 2 4 14h6l-1 8 9-12h-6z" fill="currentColor"/>',
    bag:'<path d="M5 8h14l-1.2 12a2 2 0 0 1-2 1.8H8.2a2 2 0 0 1-2-1.8z" fill="currentColor" fill-opacity=".28" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M8.5 10V6.5a3.5 3.5 0 0 1 7 0V10" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
    heart:'<path d="M12 21s-8-4.9-8-11a4.6 4.6 0 0 1 8-3.2A4.6 4.6 0 0 1 20 10c0 6.1-8 11-8 11z" fill="currentColor"/>'
  };
  return `<svg viewBox="0 0 24 24" aria-hidden="true">${paths[kind]||paths.bolt}</svg>`;
}
function openChatSheet(cycle,today){
  openModal(`<h2>Tell your expense</h2>
    <p class="muted">Type like chat — items, amounts and categories are separated for you.</p>
    <textarea id="chatExpense" rows="3" placeholder="Bought gas cylinder Rs 2060 and ate sandwich and espresso Rs 375"></textarea>
    <p class="muted" id="chatExpenseError" role="alert"></p>
    <button class="btn block" id="chatExpenseBtn" type="button">Add from chat</button>
    <button class="btn secondary block" id="chatPasteBtn" type="button" style="margin-top:10px">Paste bank / wallet message</button>`);
  $('#chatExpenseBtn').onclick=()=>{
    const items=parseChatExpenses($('#chatExpense').value,state.accounts,cycle.fixed,today);
    if(!items.length){ $('#chatExpenseError').textContent='Write item + amount, e.g. “Sandwich and espresso Rs 375”.'; return; }
    openChatPreview(items);
  };
  $('#chatPasteBtn').onclick=openPasteMessageModal;
}
function openQuickSheet(){
  const cycle=activeCycle();
  openModal(`<div class="row-between" style="align-items:center;border:0;padding:0;margin-bottom:10px"><h2 style="margin:0">Quick add</h2><button type="button" class="btn secondary small" id="editPresetsBtn">Edit</button></div>
    <div class="chips">${activePresets().slice().sort((a,b)=>cycle.entries.filter(e=>e.label===b.labelEn).length-cycle.entries.filter(e=>e.label===a.labelEn).length).map(p=>`<button type="button" class="chip" data-preset="${p.id}">${esc(state.settings.lang==='ne'?p.labelNe:p.labelEn)}${p.amount?` <small>Rs ${fmtRs(p.amount)}</small>`:''}</button>`).join('')}</div>
    <button class="btn secondary block" id="extraBtn" type="button" style="margin-top:16px">+ Money added</button>`);
  $('#editPresetsBtn').onclick=openPresetsModal;
  document.querySelectorAll('[data-preset]').forEach(b=>b.onclick=()=>{
    const p=activePresets().find(x=>x.id===b.dataset.preset);
    if(!p) return;
    const cat=p.categoryName?cycle.fixed.find(f=>normalizeItemLabel(f.name)===normalizeItemLabel(p.categoryName)):null;
    openEntryModal({kind:'daily',label:state.settings.lang==='ne'?p.labelNe:p.labelEn,amount:p.amount||'',categoryId:cat?cat.id:null,accountId:p.accountId||null,presetId:p.id});
  });
  $('#extraBtn').onclick=()=>openEntryModal({kind:'extra_in',label:'',amount:''});
}
function openPresetsModal(){
  const cycle=activeCycle();
  const list=isFamily()?(state.presetsFamily=state.presetsFamily||JSON.parse(JSON.stringify(FAMILY_PRESETS))):state.presets;
  const catNames=[...new Set((cycle?cycle.fixed:[]).map(f=>f.name))];
  openModal(`<h2>Edit quick buttons</h2>
    <p class="muted">Add, edit or remove shortcuts shown in Quick add.</p>
    ${list.map((p,i)=>`<div class="kv" style="align-items:center"><span><b>${esc(state.settings.lang==='ne'?p.labelNe:p.labelEn)}</b>${p.amount?` · Rs ${fmtRs(p.amount)}`:''}${p.categoryName?` <span class="muted">· ${esc(p.categoryName)}</span>`:''}</span><span class="cat-actions"><button type="button" data-pr-edit="${i}" aria-label="Edit">✎</button><button type="button" data-pr-del="${i}" aria-label="Delete">✕</button></span></div>`).join('')}
    <form id="presetForm" style="margin-top:14px">
      <input type="hidden" id="prIdx" value="">
      <div class="form-grid">
        <input autocomplete="off" id="prLabel" type="text" required placeholder="Label e.g. Coffee">
        <input autocomplete="off" id="prAmount" type="number" inputmode="numeric" min="0" placeholder="Default Rs">
      </div>
      <div class="form-grid" style="margin-top:8px">
        <select id="prCat"><option value="">Daily (no category)</option>${catNames.map(n=>`<option value="${esc(n)}">${esc(n)}</option>`).join('')}</select>
        <select id="prAcc"><option value="">Default account</option>${accountOptions('')}</select>
      </div>
      <div class="row" style="margin-top:12px">
        <button class="btn secondary" type="button" id="prBack">Done</button>
        <button class="btn" type="submit" id="prSave">Add button</button>
      </div>
    </form>`);
  $('#prBack').onclick=openQuickSheet;
  document.querySelectorAll('[data-pr-edit]').forEach(b=>b.onclick=()=>{
    const i=+b.dataset.prEdit, p=list[i]; if(!p)return;
    $('#prIdx').value=String(i);
    $('#prLabel').value=state.settings.lang==='ne'?p.labelNe:p.labelEn;
    $('#prAmount').value=p.amount||'';
    $('#prCat').value=p.categoryName||'';
    $('#prAcc').value=p.accountId||'';
    $('#prSave').textContent='Update button';
  });
  document.querySelectorAll('[data-pr-del]').forEach(b=>b.onclick=()=>{
    list.splice(+b.dataset.prDel,1); saveState(); openPresetsModal();
  });
  $('#presetForm').onsubmit=e=>{
    e.preventDefault();
    const lbl=$('#prLabel').value.trim(); if(!lbl)return;
    const amt=Math.max(0,parseInt($('#prAmount').value,10)||0);
    const catName=$('#prCat').value||'';
    const accId=$('#prAcc').value||'';
    const idx=$('#prIdx').value;
    if(idx!==''){
      const p=list[+idx];
      if(p){ if(state.settings.lang==='ne') p.labelNe=lbl; else p.labelEn=lbl; p.amount=amt; p.categoryName=catName; p.accountId=accId||null; }
    } else {
      list.push({id:uid(),labelNe:lbl,labelEn:lbl,amount:amt,categoryName:catName,accountId:accId||null});
    }
    saveState(); openPresetsModal();
  };
}
function cleanPendingTxns(list){
  const seen=new Set(), out=[];
  (list||[]).forEach(raw=>{ const key=String(raw||'').trim(); if(!key||seen.has(key)) return;
    if(!parsePaymentMessage(key,state.accounts)) return;
    seen.add(key); out.push(key); });
  return out.slice(-25);
}
function addPendingEntry(raw){
  const parsed=parsePaymentMessage(raw,state.accounts); if(!parsed||!parsed.amount) return false;
  const dupDate=parsed.date||todayIso();
  const cycle=(state.cycles||[]).find(c=>c.start<=dupDate&&dupDate<=c.end)||activeCycle(); if(!cycle) return false;
  if(cycle.entries.some(e=>e.date===dupDate&&e.amount===parsed.amount&&
    String(e.label||'').toLowerCase()===String(parsed.label||'').toLowerCase())) return false;
  let categoryId=null;
  if(parsed.categoryKey){ const f=cycle.fixed.find(x=>x.name.toLowerCase().includes(parsed.categoryKey)); if(f) categoryId=f.id; }
  cycle.entries.push({id:uid(),createdAt:Date.now(),kind:parsed.kind,label:parsed.label,amount:parsed.amount,
    currency:'NPR',originalAmount:parsed.amount,date:parsed.date||todayIso(),categoryId,accountId:parsed.accountId||null});
  if(categoryId) rectifySameItemEntries(state,parsed.label,cycle.fixed.find(f=>f.id===categoryId).name,null);
  return true;
}
function openPendingInbox(){
  state.pendingTxns=cleanPendingTxns(state.pendingTxns); saveState();
  const items=state.pendingTxns.map(raw=>({raw,parsed:parsePaymentMessage(raw,state.accounts)}));
  openModal(`<h2>Transaction alerts</h2><p class="muted">${items.length} pending — review before adding. Nothing is added automatically.</p>
  ${items.length?items.map((x,i)=>`<div class="kv" style="align-items:flex-start"><span><b>${esc(x.parsed.label)}</b><br><small class="muted">${esc(x.parsed.provider||'Bank / wallet')} · ${esc(x.parsed.date||todayIso())}</small></span><span style="text-align:right"><b>${x.parsed.kind==='extra_in'?'+':'−'} Rs ${fmtRs(x.parsed.amount)}</b><br>
  <button class="btn small" type="button" data-pending-edit="${i}">Add / Edit</button>
  <button class="btn secondary small" type="button" data-pending-dismiss="${i}">Dismiss</button></span></div>`).join(''):'<div class="empty">No pending alerts</div>'}
  ${items.length>1?'<button class="btn block" type="button" id="pendingAddAll" style="margin-top:14px">Add all valid</button>':''}
  <button class="btn secondary block" type="button" id="pendingClose" style="margin-top:10px">Close</button>`);
  document.querySelectorAll('[data-pending-edit]').forEach(b=>b.onclick=()=>{
    const i=Number(b.dataset.pendingEdit); const raw=state.pendingTxns[i];
    const parsed=parsePaymentMessage(raw,state.accounts);
    if(parsed&&parsed.amount) openEntryModal({...parsed,onSave:()=>{
      const j=state.pendingTxns.indexOf(raw); if(j>=0) state.pendingTxns.splice(j,1);
    }});
    else { state.pendingTxns.splice(i,1); saveState(); openPendingInbox(); }
  });
  document.querySelectorAll('[data-pending-dismiss]').forEach(b=>b.onclick=()=>{
    state.pendingTxns.splice(Number(b.dataset.pendingDismiss),1); saveState(); openPendingInbox();
  });
  const all=$('#pendingAddAll'); if(all) all.onclick=()=>{
    let added=0; state.pendingTxns.slice().forEach(raw=>{ if(addPendingEntry(raw)) added++; });
    state.pendingTxns=[]; saveState(); closeModal(); render(); toast(added+' alert(s) added');
  };
  $('#pendingClose').onclick=()=>{ closeModal(); render(); };
}
function checkPendingTxns(){ try{ if(window.AndroidBridge&&AndroidBridge.getPendingTxns){ const raw=AndroidBridge.getPendingTxns(); if(raw){
  let incoming=[]; let ackIds=null;
  try{ const parsed=JSON.parse(raw); if(Array.isArray(parsed)){ incoming=parsed.map(x=>typeof x==='string'?x:(x&&x.body||'')).filter(Boolean); ackIds=parsed.filter(x=>x&&x.id).map(x=>x.id); } }
  catch(_){ incoming=raw.split('\n---\n'); }
  const before=(state.pendingTxns||[]).length;
  state.pendingTxns=cleanPendingTxns((state.pendingTxns||[]).concat(incoming)); saveState();
  if(ackIds && ackIds.length && AndroidBridge.ackPendingTxns){ try{ AndroidBridge.ackPendingTxns(JSON.stringify(ackIds)); }catch(_){} }
  if(state.pendingTxns.length!==before && typeof view!=='undefined' && view==='home') render();
} } }catch(e){} }
function renderHome(){ state.pendingTxns=cleanPendingTxns(state.pendingTxns); setTimeout(checkPendingTxns,600);
  const s=t(), cycle=activeCycle(), today=todayIso(), c=compute(cycle,today);
  const lang=state.settings.lang;
  const todayEntries=cycle.entries.filter(e=>e.date===today).slice().reverse();
  const expenseOnly=c.totalReceived===0;
  const spentCycle=cycle.entries.filter(e=>e.kind==='daily'&&e.date>=cycle.start&&e.date<=cycle.end).reduce((a,e)=>a+e.amount,0);
  const spentTodayActual=todayEntries.filter(e=>e.kind==='daily').reduce((a,e)=>a+e.amount,0);
  const elapsedDays=Math.max(1,diffDays(today,cycle.start)+1);
  const recent=cycle.entries.filter(e=>e.kind==='daily'&&e.date>=cycle.start&&e.date<=cycle.end).slice().sort((a,b)=>b.date.localeCompare(a.date)).slice(0,4);
  const upcomingEvents=state.events.filter(ev=>ev.date>=today).sort((a,b)=>a.date.localeCompare(b.date));
  const nextEvent=upcomingEvents[0]||state.events.slice().sort((a,b)=>b.date.localeCompare(a.date))[0];
  const evStats=nextEvent?eventStats(nextEvent):null;
  const billsDue=state.subscriptions.filter(x=>subscriptionStatus(x).days<=7).length;
  const heroLabel=expenseOnly?'Spent today ›':(c.poolLeft<=0?s.paisaSakiyo:(isFamily()?'Household safe to spend today':s.remainingToday));
  const heroAmount=expenseOnly?spentTodayActual:c.remainingToday;
  const hideBal=!!state.settings.hideBalances;
  const money=v=>hideBal?'Rs ••••':'Rs '+fmtRs(v);
  $('#app').innerHTML=`${state.pendingTxns.length?`<button type="button" class="btn block" id="pendingPill" style="margin:10px 0">🔔 ${state.pendingTxns.length} transaction alert(s) — review</button>`:''}
    <section class="glass-hero">
      <div class="date-line">${esc(fmtBs(today,lang))} <span class="ad">· ${esc(fmtAd(today))}</span>
      <button type="button" id="hideBalBtn" aria-label="${hideBal?'Show balances':'Hide balances'}" style="background:none;border:0;font-size:20px;color:inherit">${hideBal?'🙈':'👁'}</button></div>
      <button type="button" class="tap-hero" id="spentTodayTap">
        <span class="big-label">${esc(heroLabel)}</span>
        <span class="big-number ${heroAmount<0?'negative':''}">${hideBal?'Rs ••••':`<span class="rs">Rs</span> ${heroAmount<0?'−':''}${fmtRs(heroAmount)}`}</span>
      </button>
      <div class="glass-hero-sub">${hideBal?'Balances hidden':expenseOnly?'Expense-only mode · no income added':s.limitLine(fmtRs(c.todayLimit),fmtRs(c.spentToday))+(c.poolLeft>0&&c.todayLimit>0&&c.spentToday>c.todayLimit?' · ⚠ over today\'s limit':'')}</div>
      ${(!hideBal&&!expenseOnly&&(c.daysLeft>1||c.savingsGoal>0))?`<div class="glass-hero-sub" style="font-size:12.5px;opacity:.88;margin-top:4px">${c.daysLeft>1?`If Rs 0 more today → tomorrow <b>Rs ${fmtRs(c.tomorrowLimit)}</b>`:''}${c.daysLeft>1&&c.savingsGoal>0?' · ':''}${c.savingsGoal>0?`Saving Rs ${fmtRs(c.savingsGoal)} first`:''}</div>`:''}
      <div class="glass-hero-stats">
        <button type="button" id="spentCycleTap"><small>Spent this cycle ›</small><strong>${money(spentCycle)}</strong></button>
        <button type="button" id="avgDayTap"><small>${expenseOnly?'Average / day ›':'Pool left'}</small><strong>${money(expenseOnly?Math.round(spentCycle/elapsedDays):Math.max(0,c.poolLeft))}</strong></button>
      </div>
      ${c.pastEnd?`<div class="notice">${esc(s.pastEnd)}<div style="margin-top:10px"><button class="btn small" id="endStartBtn" type="button">${esc(s.endStart)}</button></div></div>`:''}
    </section>
    <section class="glass-actions">
      <button type="button" class="glass-action" id="actChat"><span class="glass-icon">${glassIcon('chat')}</span>Chat</button>
      <button type="button" class="glass-action" id="actReceipt"><span class="glass-icon">${glassIcon('receipt')}</span>Add / Scan</button>
      <button type="button" class="glass-action" id="actQuick"><span class="glass-icon">${glassIcon('bolt')}</span>Quick</button>
      <button type="button" class="glass-action" id="actList"><span class="glass-icon">${glassIcon('bag')}</span>List</button>
    </section>
    <section class="glass-tiles">
      <button type="button" class="glass-tile" id="tileBills"><small>Bills</small><strong>${billsDue?billsDue+' due soon':'None due'}</strong></button>
      <button type="button" class="glass-tile" id="tileEvent"><small>${nextEvent?esc(nextEvent.name):'Event'}</small><strong>${evStats?evStats.daysLeft+' days · '+(hideBal?'Rs •••• left':'Rs '+fmtRs(evStats.remaining)+' left'):'Add event'}</strong></button>
      <button type="button" class="glass-tile" id="tileAccounts"><small>Accounts</small><strong>${state.accounts.filter(a=>!a.archived).length} accounts ›</strong></button>
      <button type="button" class="glass-tile" id="tileCats"><small>Categories</small><strong>${cycle.fixed.length} budgets ›</strong></button>
    </section>
    <section class="card glass-card"><h2>Recent</h2>
      ${recent.length?recent.map(e=>entryRow(e)).join(''):`<div class="empty">${esc(s.noToday)}</div>`}
    </section>`;
  const pp=$('#pendingPill'); if(pp) pp.onclick=openPendingInbox;
  $('#hideBalBtn').onclick=()=>{ state.settings.hideBalances=!state.settings.hideBalances; saveState(); render(); };
  $('#spentTodayTap').onclick=()=>openSpendList('Spent today',todayEntries);
  $('#spentCycleTap').onclick=()=>openSpendList('Spent this cycle',cycle.entries);
  $('#avgDayTap').onclick=()=>openSpendList('Spent this cycle',cycle.entries);
  const es=$('#endStartBtn'); if(es) es.onclick=()=>endCycleAndStartNew();
  $('#actChat').onclick=()=>openChatSheet(cycle,today);
  $('#actReceipt').onclick=()=>openEntryModal({kind:'daily',label:'',amount:'',scanReceipt:false});
  $('#actQuick').onclick=openQuickSheet;
  $('#actList').onclick=()=>{view='list';render();};
  $('#tileBills').onclick=()=>{segState.money='bills';view='money';render();};
  $('#tileAccounts').onclick=()=>{segState.money='accounts';view='money';render();};
  $('#tileEvent').onclick=()=>{ if(state.events.length){segState.money='events';view='money';render();} else openEventModal(); };
  $('#tileCats').onclick=()=>{segState.cycle='cats';view='cycle';render();};
  bindEntryButtons();
}
function entryRow(e){
  const owner = cycleOfEntry(e);
  const cat = e.categoryId && owner ? owner.fixed.find(f=>f.id===e.categoryId) : null;
  const acc = e.accountId ? state.accounts.find(a=>a.id===e.accountId) : null;
  const rd=receiptDataFor(e);
  return `<div class="entry" data-entry-row="${e.id}">${(e.receiptId||rd)?`<button type="button" class="receipt-thumb" data-receipt="${e.id}" aria-label="View receipt">${rd&&!rd.startsWith('data:application/pdf')?`<img src="${rd}" alt="">`:'<span class="receipt-pdf">Receipt</span>'}</button>`:''}<div>${esc(e.label||'—')}${cat?` <span class="muted">· ${esc(cat.name)}</span>`:''}${acc?` <span class="muted">· ${esc(acc.name)}</span>`:''}${e.member?` <span class="muted">· ${esc(e.member)}</span>`:''}${e.note?`<div class="muted" style="font-size:12px">📝 ${esc(e.note)}</div>`:''}${e.createdAt?`<div class="muted" style="font-size:12px">${new Date(e.createdAt).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'})}</div>`:''}</div>
    <div class="amt ${e.kind==='extra_in'?'in':''}">${state.settings.hideBalances?'•••':`${e.kind==='extra_in'?'+':'−'} ${e.currency==='INR'?`₹${fmtRs(e.originalAmount)} <span class="muted">(Rs ${fmtRs(e.amount)})</span>`:`Rs ${fmtRs(e.amount)}`}`}</div>
</div>`;
}
function copyText(txt){ const done=()=>toast('Copied');
  if(navigator.clipboard&&navigator.clipboard.writeText){ navigator.clipboard.writeText(txt).then(done).catch(()=>{}); return; }
  const ta=document.createElement('textarea'); ta.value=txt; document.body.appendChild(ta); ta.select();
  try{document.execCommand('copy'); done();}catch(_){} ta.remove(); }
function longPress(el,fn){ let timer,sx=0,sy=0; el.addEventListener('pointerdown',e=>{sx=e.clientX;sy=e.clientY;timer=setTimeout(()=>{ try{navigator.vibrate&&navigator.vibrate(30);}catch(_){} fn(); },550);}); el.addEventListener('pointermove',e=>{if(Math.hypot(e.clientX-sx,e.clientY-sy)>8)clearTimeout(timer);}); ['pointerup','pointerleave','pointercancel'].forEach(ev=>el.addEventListener(ev,()=>clearTimeout(timer))); }
function bindEntryButtons(){
  document.querySelectorAll('[data-entry-row]').forEach(el=>longPress(el,()=>{
    const e=state.cycles.flatMap(c=>c.entries).find(x=>x.id===el.dataset.entryRow); if(!e)return;
    const same=state.cycles.flatMap(c=>c.entries).filter(x=>(x.label||'').toLowerCase()===(e.label||'').toLowerCase());
    openModal(`<h2>${esc(e.label||'')}</h2><p class="muted">Rs ${fmtRs(e.amount)} · ${esc(fmtBs(e.date,state.settings.lang))}${e.createdAt?' · '+new Date(e.createdAt).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'}):''}<br>Bought ${same.length} time(s) · total Rs ${fmtRs(same.reduce((a,x)=>a+x.amount,0))} · avg Rs ${fmtRs(Math.round(same.reduce((a,x)=>a+x.amount,0)/same.length))}</p>
    <button class="btn block" type="button" id="lpEdit">Edit</button>
    <button class="btn secondary block" type="button" id="lpCopy" style="margin-top:10px">Copy</button>
    <button class="btn secondary block" type="button" id="lpDel" style="margin-top:10px">Delete</button>
    <button class="btn secondary block" type="button" id="lpClose" style="margin-top:10px">Close</button>`);
    $('#lpClose').onclick=closeModal;
    $('#lpEdit').onclick=()=>openEntryModal({...e,editingId:e.id});
    $('#lpCopy').onclick=()=>copyText((e.label||'')+' — Rs '+fmtRs(e.amount)+' · '+fmtBs(e.date,state.settings.lang));
    $('#lpDel').onclick=()=>{ const cycle=state.cycles.find(c=>c.entries.some(x=>x.id===e.id)); const idx=cycle.entries.findIndex(x=>x.id===e.id); const [removed]=cycle.entries.splice(idx,1); saveState(); closeModal(); render(); toast(t().deleted,t().undo,()=>{cycle.entries.splice(idx,0,removed);saveState();render();}); };
  }));
  document.querySelectorAll('[data-receipt]').forEach(b=>b.onclick=async ()=>{
    const e=state.cycles.flatMap(c=>c.entries).find(x=>x.id===b.dataset.receipt);
    if(!e) return;
    const rd=receiptDataFor(e)||await receiptVaultGet(e.receiptId);
    if(!rd){ toast('Receipt file not found on this phone'); return; }
    openModal(`<h2>Receipt</h2><p class="muted">${esc(e.label||'')} · Rs ${fmtRs(e.amount)} · ${esc(fmtBs(e.date,state.settings.lang))}</p>${rd.startsWith('data:application/pdf')?`<div class="pdf-card"><span class="receipt-pdf" style="width:56px;height:56px;font-size:14px">PDF</span><strong>PDF receipt attached</strong><small>Save to device storage to view in your PDF app.</small></div>`:`<img class="receipt-full" src="${rd}" alt="Receipt photo">`}<button class="btn block" type="button" id="receiptSaveDevice" style="margin-top:14px">Save to device storage</button><button class="btn secondary block" type="button" id="receiptClose" style="margin-top:10px">${esc(t().cancel)}</button>`);
    const sd=$('#receiptSaveDevice'); if(sd) sd.onclick=()=>{ const where=saveReceiptToDevice(e,rd); toast(where?'Receipt saved in '+where:'Could not save receipt'); };
    const c=$('#receiptClose'); if(c) c.onclick=closeModal;
  });
  document.querySelectorAll('[data-edit-entry]').forEach(b=>b.onclick=()=>{
    const e = state.cycles.flatMap(c=>c.entries).find(x=>x.id===b.dataset.editEntry);
    if(e) openEntryModal({...e, editingId:e.id});
  });
  document.querySelectorAll('[data-del-entry]').forEach(b=>b.onclick=()=>{
    const cycle = state.cycles.find(c=>c.entries.some(x=>x.id===b.dataset.delEntry)) || activeCycle();
    const idx = cycle.entries.findIndex(x=>x.id===b.dataset.delEntry);
    if(idx<0) return;
    const [removed] = cycle.entries.splice(idx,1);
    saveState(); render();
    toast(t().deleted, t().undo, ()=>{ cycle.entries.splice(idx,0,removed); saveState(); render(); });
  });
}
const segState={hist:'overview',cycle:'cats',money:'accounts',set:'general'};
function segHtml(scope,items,active){ active=segState[scope]||active;
  return `<div class="seg" role="tablist">${items.map(([id,label])=>`<button type="button" data-seg="${scope}:${id}" class="${id===active?'active':''}">${label}</button>`).join('')}</div>`;
}
function bindSeg(scope,active){
  active=segState[scope]||active;
  const show=id=>{ segState[scope]=id;
    document.querySelectorAll(`[data-panel^="${scope}:"]`).forEach(el=>{ el.style.display=el.dataset.panel===scope+':'+id?'':'none'; });
    document.querySelectorAll(`[data-seg^="${scope}:"]`).forEach(b=>b.classList.toggle('active',b.dataset.seg===scope+':'+id));
  };
  document.querySelectorAll(`[data-seg^="${scope}:"]`).forEach(b=>b.onclick=()=>show(b.dataset.seg.split(':')[1]));
  show(active);
}

let topScope='cycle';
function topPanel(cycle){
  const ents=(topScope==='all'?state.cycles.flatMap(c=>c.entries||[]):(cycle.entries||[])).filter(e=>e.kind==='daily');
  const groups={};
  ents.forEach(e=>{ const k=normalizeItemLabel(e.label||'Other'); (groups[k]=groups[k]||{label:e.label,total:0,count:0,dates:[]}); groups[k].total+=e.amount; groups[k].count++; groups[k].dates.push(e.date); });
  const list=Object.values(groups); const total=ents.reduce((a,e)=>a+e.amount,0)||1;
  const byMoney=list.slice().sort((a,b)=>b.total-a.total).slice(0,10);
  const byFreq=list.filter(g=>g.count>1).sort((a,b)=>b.count-a.count||b.total-a.total).slice(0,10);
  const row=(g,val,bar)=>`<div style="padding:10px 2px;border-bottom:1px solid var(--border)"><div class="row-between"><span>${esc(g.label)} <span class="muted">×${g.count}</span></span><b>${val}</b></div><div style="height:8px;border-radius:99px;background:var(--surface2);margin-top:6px"><div style="height:8px;border-radius:99px;background:var(--accent);width:${bar}%"></div></div></div>`;
  return `<section class="card" data-panel="hist:top"><div class="row" style="margin-bottom:10px">
    <button type="button" class="btn ${topScope==='cycle'?'':'secondary'} small" data-top-scope="cycle">This cycle</button>
    <button type="button" class="btn ${topScope==='all'?'':'secondary'} small" data-top-scope="all">All time</button></div>
    ${list.length?`<h2>Most money spent on</h2>${byMoney.map(g=>row(g,'Rs '+fmtRs(g.total)+' · '+Math.round(g.total/total*100)+'%',Math.max(2,Math.round(g.total/total*100)))).join('')}
    <h2 style="margin-top:18px">Most repetitive</h2>${byFreq.length?byFreq.map(g=>row(g,'×'+g.count+' · Rs '+fmtRs(g.total),Math.max(2,Math.round(g.count/(byFreq[0].count||1)*100)))).join(''):'<p class="muted">No repeats yet.</p>'}`:'<p class="muted">No expenses yet.</p>'}</section>`;
}
function renderHistory(){
  const s=t(), cycle=activeCycle(), lang=state.settings.lang, an=monthlyAnalytics(cycle);
  const byDay={};
  (cycle.entries||[]).filter(e=>!memberFilter||e.member===memberFilter)
    .forEach(e=>{ if(e&&e.date) (byDay[e.date]=byDay[e.date]||[]).push(e); });
  const days=Object.keys(byDay).sort().reverse();
  $('#app').innerHTML = `<h1>${esc(s.history)}</h1>${segHtml('hist',[['overview','Overview'],['trends','Trends'],['top','Top'],['entries','Entries']],'overview')}
    <section class="card" data-panel="hist:overview"><h2>${esc(s.analytics)}</h2>
      ${(()=>{const days=Math.max(1,diffDays(todayIso(),cycle.start)+1);const avg=Math.round(an.spent/days);const has=an.income>0;const count=(cycle.entries||[]).length;return `<div class="an-grid">
        <div class="an-card"><div class="an-label"><span class="an-dot" style="background:var(--accent)"></span>${esc(s.spent).toUpperCase()}</div><div class="an-value">${fmtMoney(an.spent)}</div><div class="an-sub">${count} entries this cycle</div></div>
        <div class="an-card"><div class="an-label"><span class="an-dot" style="background:${has?'#16a34a':'#2563eb'}"></span>${has?esc(s.income).toUpperCase():'AVG / DAY'}</div><div class="an-value">${fmtMoney(has?an.income:avg)}</div><div class="an-sub">${has?(an.spent>an.income?'Over budget':'Within budget'):'Day '+days+' of cycle'}</div></div>
        ${an.topCategory?`<div class="an-pill"><span class="an-pill-label">TOP SPEND</span><span class="an-pill-val">${esc(an.topCategory.name)} · ${fmtMoney(an.topCategory.amount)}</span></div>`:''}
      </div>`;})()}
      ${(()=>{const idx=state.cycles.findIndex(x=>x.id===cycle.id); const prev=idx>0?state.cycles[idx-1]:null; const cmp=cycleComparison(cycle,prev); if(!cmp||!cmp.previousTotal) return '';
        return `<div style="margin-top:14px;padding-top:12px;border-top:1px solid var(--border)"><div class="row-between" style="border:0;padding:0"><b>vs previous cycle</b><span class="${cmp.diff>0?'neg':''}"><b>${cmp.diff>0?'▲':'▼'} ${cmp.pct!==null?Math.abs(cmp.pct)+'% · ':''}Rs ${fmtRs(Math.abs(cmp.diff))}</b></span></div>${cmp.categories.map(c=>`<div class="kv" style="padding:5px 0;font-size:13px"><span>${esc(c.name)}</span><span class="${c.diff>0?'neg':'muted'}">${c.diff>0?'▲':'▼'} ${c.pct!==null?Math.abs(c.pct)+'% · ':''}Rs ${fmtRs(Math.abs(c.diff))}</span></div>`).join('')}</div>`;})()}
      <h3 class="an-subhead">Where the money went — this cycle</h3>
      ${pieChart(Object.entries(an.byCategory).sort((a,b)=>b[1]-a[1]).map(([k,v])=>({label:k,value:v})),cycle)}
      <h3>By account</h3>
      ${barChart(Object.entries(an.byAccount).sort((a,b)=>b[1]-a[1]).map(([k,v])=>({label:k,value:v})))}
    </section>
    <section class="card" data-panel="hist:trends"><h2>Daily spending</h2>
      ${columnChart(dailySeries(cycle).map(d=>({label:String(adToBs(d.date)?adToBs(d.date).day:d.date.slice(8)),value:d.total,date:d.date})))}
    </section>
    <section class="card" data-panel="hist:trends"><h2>This year (BS) · ${monthlySeries(state)[0]?monthlySeries(state)[0].year:''}</h2>
      ${columnChart(monthlySeries(state).map(m=>({label:(lang==='ne'?m.labelNe:m.label).slice(0,4),value:m.total,monthKey:m.year+'-'+m.month})))}
      ${monthlySeries(state).filter(m=>m.total>0).map(m=>{
        const inMonth=d=>{const bs=adToBs(d);return bs&&bs.year===m.year&&bs.month===m.month;};
        const ents=state.cycles.flatMap(c=>c.entries||[]).filter(e=>e.kind==='daily'&&(!memberFilter||e.member===memberFilter)&&inMonth(e.date)).sort((a,b)=>b.date.localeCompare(a.date));
        const seenPp=new Set(); let ppTot=0;
        (state.cycles||[]).forEach(c=>(c.fixed||[]).forEach(f=>{ if(f.prepaid&&f.prepaid.id&&!seenPp.has(f.prepaid.id)&&inMonth(f.prepaid.start)){ seenPp.add(f.prepaid.id); ppTot+=f.prepaid.total||0; } }));
        const evTot=(state.events||[]).flatMap(ev=>(ev.items||[]).flatMap(it=>(it.payments||[]).filter(p=>inMonth(p.date)))).reduce((a,p)=>a+p.amount,0);
        const agTot=(state.agriculture||[]).filter(a=>a.kind!=='sale'&&inMonth(a.date)).reduce((x,a)=>x+(a.amount||0),0);
        const feeTot=(state.transfers||[]).filter(tr=>tr.fee&&inMonth(tr.date)).reduce((x,tr)=>x+tr.fee,0);
        const extras=[ppTot?['Prepaid plans',ppTot]:null,evTot?['Event advances',evTot]:null,agTot?['Agriculture',agTot]:null,feeTot?['Transfer fees',feeTot]:null].filter(Boolean);
        return `<button type="button" class="row-between month-row" data-month="${m.year}-${m.month}" style="width:100%;background:none;border:0;border-bottom:1px solid var(--border);padding:14px 2px;font:inherit;color:var(--text);cursor:pointer"><span>${esc(lang==='ne'?m.labelNe:m.label)} ${m.year} <span class="muted">▾</span></span><strong>Rs ${fmtRs(m.total)}</strong></button><div class="month-entries" id="month-${m.year}-${m.month}" style="display:none">${extras.map(([lbl,v])=>`<div class="kv" style="padding:7px 2px;font-size:13px"><span class="muted">${esc(lbl)}</span><b>Rs ${fmtRs(v)}</b></div>`).join('')}${ents.map(e=>entryRow(e)).join('')||(!extras.length?'<p class="muted">—</p>':'')}</div>`;
      }).join('')||'<p class="muted">No spending yet this year.</p>'}
    </section>
    ${topPanel(cycle)}
    <section class="card" data-panel="hist:entries"><div class="chips">${['',...MEMBERS].map(m=>`<button type="button" class="chip" data-member-filter="${m}" ${memberFilter===m?'style="outline:2px solid var(--orange)"':''}>${m||'All'}</button>`).join('')}</div>
    <button class="btn block" type="button" id="stmtBtn" style="margin-top:12px">Statement PDF · date range</button><div class="form-grid" style="margin-top:12px"><div><label>From</label><input autocomplete="off" id="histFrom" type="date"></div><div><label>To</label><input autocomplete="off" id="histTo" type="date"></div></div>
    <div class="row" style="margin-top:8px"><button type="button" class="btn" id="histView" style="flex:2">View range</button><button type="button" class="btn secondary" id="histYesterday" style="flex:1">Yesterday</button><button type="button" class="btn secondary" id="histToday" style="flex:1">Today</button></div>
    <input id="searchBox" type="search" placeholder="${esc(s.search)}" autocomplete="off" style="margin-top:12px">
      <div id="searchResults"></div></section><div id="historyList" data-panel="hist:entries">` + (days.length ? days.map(day=>{
    const total = byDay[day].filter(e=>e.kind==='daily').reduce((a,e)=>a+e.amount,0);
    return `<div class="day-head"><span>${esc(fmtBs(day,lang))} <span class="muted">· ${esc(fmtAd(day))}</span></span><span>Rs ${fmtRs(total)}</span></div>
      <section class="card" style="margin-top:6px">${byDay[day].slice().reverse().map(e=>entryRow(e)).join('')}</section>`;
  }).join('') : `<div class="empty">${esc(s.noToday)}</div>`) + `</div>`;
  document.querySelectorAll('[data-bar-date],[data-bar-month]').forEach(el=>el.onclick=e=>{ if(!e.target.classList.contains('col-bar')) return;
    let list=[]; const all=state.cycles.flatMap(c=>c.entries||[]).filter(x=>!memberFilter||x.member===memberFilter);
    if(el.dataset.barDate) list=all.filter(x=>x.date===el.dataset.barDate);
    else if(el.dataset.barMonth){ const [y,m]=el.dataset.barMonth.split('-').map(Number); list=all.filter(x=>{const b=adToBs(x.date); return b&&b.year===y&&b.month===m;}); }
    if(list.length){
      const expTot=list.filter(x=>x.kind==='daily').reduce((a,x)=>a+x.amount,0);
      const incTot=list.filter(x=>x.kind==='extra_in').reduce((a,x)=>a+x.amount,0);
      openModal('<h2>Transactions</h2>'+list.slice().sort((a,b)=>String(b.date).localeCompare(String(a.date))).map(x=>entryRow(x)).join('')+
        '<div class="row-between"><strong>Total spent</strong><strong>Rs '+fmtRs(expTot)+'</strong></div>'+
        (incTot?'<div class="row-between"><span>Income</span><strong class="in">+Rs '+fmtRs(incTot)+'</strong></div>':'')+
        '<button class="btn block" type="button" id="chartTxnClose">Close</button>');
      const cc=$("#chartTxnClose"); if(cc) cc.onclick=closeModal; bindEntryButtons();
    }
  });
  document.querySelectorAll('[data-pie-slice]').forEach(el=>el.onclick=()=>{
    selectedPieCategory=selectedPieCategory===el.dataset.pieSlice?'':el.dataset.pieSlice; renderHistory();
  });
  document.querySelectorAll('[data-member-filter]').forEach(b=>b.onclick=()=>{ memberFilter=b.dataset.memberFilter; renderHistory(); });
  $('#stmtBtn').onclick=()=>{ openModal(`<h2>Expense statement</h2>
    <div class="form-grid"><div><label>From</label><input autocomplete="off" id="stFrom" type="date" value="${addDays(todayIso(),-29)}"></div><div><label>To</label><input autocomplete="off" id="stTo" type="date" value="${todayIso()}"></div></div>
    <div class="row" style="margin-top:14px"><button class="btn secondary" type="button" id="stCancel">Cancel</button><button class="btn" type="button" id="stGen">Generate PDF</button></div>`);
    $('#stCancel').onclick=closeModal;
    $('#stGen').onclick=()=>{ const from=$('#stFrom').value,to=$('#stTo').value; if(!from||!to)return;
      const rows=state.cycles.flatMap(c=>c.entries||[]).filter(e=>e.date>=from&&e.date<=to).sort((a,b)=>a.date<b.date?-1:a.date>b.date?1:(a.createdAt||0)-(b.createdAt||0));
      const lines=['Aaja Kati? - Expense Statement','Period: '+from+' to '+to,'Generated: '+todayIso(),''];
      let cur='',dayTot=0,grand=0;
      const flush=()=>{ if(cur) lines.push('  Day total: Rs '+fmtRs(dayTot),''); };
      rows.forEach(e=>{ if(e.date!==cur){ flush(); cur=e.date; dayTot=0; lines.push(fmtBs(cur,'en')+' ('+cur+')'); }
        const tm=e.createdAt?new Date(e.createdAt).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'}):'';
        lines.push('  '+(tm?tm+'  ':'')+(e.label||'-')+'  '+(e.kind==='extra_in'?'+':'-')+' Rs '+fmtRs(e.amount));
        if(e.kind==='daily'){dayTot+=e.amount;grand+=e.amount;} });
      flush(); lines.push('TOTAL EXPENSES: Rs '+fmtRs(grand),'','Created by Ravi Yadav (github.com/08raviyadav)');
      downloadStatementPdf('aaja-kati-statement-'+from+'-to-'+to+'.pdf',rows,from,to,grand);
      closeModal(); toast('Statement PDF generated'); }; };
  const showDate=d=>{ const all=state.cycles.flatMap(c=>c.entries||[]).filter(x=>x.date===d).sort((a,b)=>(b.createdAt||0)-(a.createdAt||0));
    const tot=all.filter(x=>x.kind==='daily').reduce((a,x)=>a+x.amount,0);
    $('#historyList').style.display='none';
    $('#searchResults').innerHTML=`<div class="day-head"><span>${esc(fmtBs(d,lang))} · ${esc(fmtAd(d))}</span><span>Rs ${fmtRs(tot)}</span></div>`+(all.length?all.map(x=>entryRow(x)).join(''):'<div class="empty">No expenses this date</div>');
    bindEntryButtons(); };
  $('#histView').onclick=()=>{ const f=$('#histFrom').value,t2=$('#histTo').value; if(!f||!t2)return;
    if(f>t2){ toast(t().invalidDates); return; }
    const all=state.cycles.flatMap(c=>c.entries||[]).filter(x=>x.date>=f&&x.date<=t2).sort((a,b)=>a.date<b.date?1:-1);
    const tot=all.filter(x=>x.kind==='daily').reduce((a,x)=>a+x.amount,0);
    $('#historyList').style.display='none';
    $('#searchResults').innerHTML=`<div class="day-head"><span>${esc(f)} to ${esc(t2)}</span><span>Rs ${fmtRs(tot)}</span></div>`+(all.length?all.map(x=>entryRow(x)).join(''):'<div class="empty">No expenses in range</div>');
    bindEntryButtons(); };
  $('#histYesterday').onclick=()=>{ const d=addDays(todayIso(),-1); $('#histFrom').value=d; $('#histTo').value=d; showDate(d); };
  $('#histToday').onclick=()=>{ const d=todayIso(); $('#histFrom').value=d; $('#histTo').value=d; showDate(d); };
  $('#searchBox').oninput=e=>{
    $('#historyList').style.display = e.target.value ? 'none' : '';
    const res=searchTransactions(state,e.target.value);
    const tot=res.filter(x=>x.kind==='daily').reduce((a,x)=>a+x.amount,0); $('#searchResults').innerHTML=res.length?`<div class="day-head"><span>${res.length} entries</span><span>Total Rs ${fmtRs(tot)}</span></div>`+res.map(x=>entryRow(x)).join(''):(e.target.value?`<div class="empty">—</div>`:'');
    bindEntryButtons();
  };
  document.querySelectorAll('.month-row').forEach(b=>b.onclick=()=>{const d=document.getElementById('month-'+b.dataset.month); if(d)d.style.display=d.style.display==='none'?'':'none';});
  document.querySelectorAll('[data-top-scope]').forEach(b=>b.onclick=()=>{topScope=b.dataset.topScope;render();});
  bindEntryButtons(); bindSeg('hist','overview');
}
function renderCycle(){
  const s=t(), cycle=activeCycle(), lang=state.settings.lang, sum=cycleSummary(cycle);
  const past = state.cycles.filter(c=>c.id!==cycle.id && c.closedAt);
  $('#app').innerHTML = `
    <h1>${esc(s.cycle)}</h1>${segHtml('cycle',[['cats','Categories'],['summary','Summary'],['past','Past']],'cats')}
    <p class="muted">${esc(fmtBs(cycle.start,lang))} → ${esc(fmtBs(cycle.end,lang))} · ${esc(fmtAd(cycle.start))} → ${esc(fmtAd(cycle.end))}</p>
    <section class="card" data-panel="cycle:cats"><h2>${esc(s.fixed)}</h2><p class="muted">${esc(s.monthlyHint)}</p>
      ${categoryRows(cycle,true)}
      <button class="btn secondary block" id="addFixedBtn" type="button" style="margin-top:12px">+ ${esc(s.addFixed)}</button>
    </section>
    <section class="card" data-panel="cycle:summary"><h2>${esc(s.summary)}</h2>
      <div class="kv"><span>${esc(s.received)}</span><b>Rs ${fmtRs(sum.totalReceived)}</b></div>
      <div class="kv"><span>${esc(s.fixed)} (${esc(s.budget)})</span><b>Rs ${fmtRs(sum.fixedTotal)}</b></div>
      <div class="kv"><span>${esc(s.fixed)} (${esc(s.spent)})</span><b>Rs ${fmtRs(sum.categorySpent)}</b></div>
      <div class="kv"><span>${esc(s.dailySpent)}</span><b>Rs ${fmtRs(sum.dailySpent)}</b></div>
      <div class="kv"><span>${esc(s.avgDay)}</span><b>Rs ${fmtRs(sum.avgPerDay)}</b></div>
      ${sum.highestDay?`<div class="kv"><span>${esc(s.highestDay)}</span><b>${esc(fmtBs(sum.highestDay,lang))} · Rs ${fmtRs(sum.highestAmount)}</b></div>`:''}
      <div class="kv"><span>${esc(s.baki)}</span><b>Rs ${sum.baki<0?'−':''}${fmtRs(sum.baki)}</b></div>
      <div class="row" style="margin-top:14px">
        <button class="btn secondary" id="editCycleBtn" type="button">${esc(s.editCycle)}</button>
        <button class="btn" id="endCycleBtn" type="button">${esc(s.endStart)}</button>
      </div>
      <p style="margin-top:14px"><a href="https://outrank.raviyadav.com.np" rel="noopener">${esc(s.outrank)}</a></p>
    </section>
    <section class="card" data-panel="cycle:past"><h2>${esc(s.pastCycles)}</h2>
      ${past.length ? past.slice().reverse().map(c=>{ const ps=cycleSummary(c); const cnt=(c.entries||[]).length;
        return `<button type="button" class="row-between" data-open-past="${c.id}" style="width:100%;background:none;border:0;border-bottom:1px solid var(--border);padding:12px 2px;font:inherit;color:var(--text);text-align:left;cursor:pointer"><span><b>${esc(fmtBs(c.start,lang))} → ${esc(fmtBs(c.end,lang))}</b>${c.demo?' (Demo)':''}<br><small class="muted">${cnt} entr${cnt===1?'y':'ies'} · spent Rs ${fmtRs(ps.dailySpent+ps.categorySpent)}</small></span><b>Rs ${ps.baki<0?'−':''}${fmtRs(ps.baki)} ›</b></button>`;}).join('')
        : `<div class="empty">${esc(s.noPast)}</div>`}
    </section>`;
  document.querySelectorAll('[data-open-past]').forEach(b=>b.onclick=()=>{
    const pc=state.cycles.find(x=>x.id===b.dataset.openPast);
    if(pc) openPastCycleModal(pc);
  });
  bindCategoryButtons(cycle);
  $('#addFixedBtn').onclick=()=>openFixedModal(null);
  $('#editCycleBtn').onclick=openEditCycleModal;
  $('#endCycleBtn').onclick=endCycleAndStartNew; bindSeg('cycle','cats');
}
function openPastCycleModal(pc){
  const s=t(), lang=state.settings.lang, ps=cycleSummary(pc), cats=categoryStats(pc);
  const ents=(pc.entries||[]).slice().sort((a,b)=>String(b.date).localeCompare(String(a.date))||(b.createdAt||0)-(a.createdAt||0));
  openModal(`<h2>${esc(fmtBs(pc.start,lang))} → ${esc(fmtBs(pc.end,lang))}${pc.demo?' (Demo)':''}</h2>
    <p class="muted">${esc(fmtAd(pc.start))} → ${esc(fmtAd(pc.end))}</p>
    <div class="kv"><span>${esc(s.received)}</span><b>Rs ${fmtRs(ps.totalReceived)}</b></div>
    <div class="kv"><span>${esc(s.fixed)} (${esc(s.budget)})</span><b>Rs ${fmtRs(ps.fixedTotal)}</b></div>
    <div class="kv"><span>${esc(s.fixed)} (${esc(s.spent)})</span><b>Rs ${fmtRs(ps.categorySpent)}</b></div>
    <div class="kv"><span>${esc(s.dailySpent)}</span><b>Rs ${fmtRs(ps.dailySpent)}</b></div>
    <div class="kv"><span>${esc(s.baki)}</span><b>Rs ${ps.baki<0?'−':''}${fmtRs(ps.baki)}</b></div>
    ${cats.length?`<h3 style="margin-top:16px">${esc(s.fixed)}</h3>${cats.map(c=>`<div class="kv"><span>${esc(c.name)}</span><b>Rs ${fmtRs(c.spent)}${c.budget?` <span class="muted">/ Rs ${fmtRs(c.budget)}</span>`:''}</b></div>`).join('')}`:''}
    <h3 style="margin-top:16px">${esc(s.history)} (${ents.length})</h3>
    ${ents.length?ents.map(e=>entryRow(e)).join(''):'<div class="empty">—</div>'}
    <button class="btn block" type="button" id="pastCycleClose" style="margin-top:16px">Close</button>`);
  bindEntryButtons();
  $('#pastCycleClose').onclick=closeModal;
}


function accountOptions(selected){
  return state.accounts.filter(a=>!a.archived).map(a=>`<option value="${a.id}" ${selected===a.id?'selected':''}>${esc(a.name)}</option>`).join('');
}

const STARTER_GROCERIES=[['Dal',1,'kg'],['Chini',1,'kg'],['Masala',1,'pkt'],['Chamal',5,'kg'],['Tel',1,'L'],['Nun',1,'pkt'],['Atta',2,'kg'],['Sabun',1,'pcs'],['Dudh',1,'L'],['Anda',12,'pcs']];
function catalogItem(name){ const k=normalizeItemLabel(name); return (state.itemCatalog||[]).find(c=>normalizeItemLabel(c.name)===k); }
function priceHike(cat){ const st=rateStatsForItem(cat); if(!st||st.prev===null||!st.prev||st.last===st.prev) return ''; const pct=Math.round((st.last-st.prev)/st.prev*100); if(!pct) return ''; return pct>0?` <span class="neg">↑${pct}%</span>`:` <span style="color:#16a34a">↓${Math.abs(pct)}%</span>`; }

function previousShoppingLists(){
  state.shoppingHistory=Array.isArray(state.shoppingHistory)?state.shoppingHistory:[];
  if(!state.shoppingHistory.length&&(state.itemCatalog||[]).length){
    const byDate={};
    (state.itemCatalog||[]).forEach(c=>(c.history||[]).forEach(h=>{ if(!h.date)return; (byDate[h.date]=byDate[h.date]||[]).push({name:c.name,qty:h.qty||1,unit:c.unit,estPrice:h.paid||0,actualPrice:h.paid||0}); }));
    state.shoppingHistory=Object.keys(byDate).sort().reverse().map(d=>({id:'cat-'+d,key:'cat|'+d,date:d,items:byDate[d],total:byDate[d].reduce((a,i)=>a+i.actualPrice,0)}));
  }
  return state.shoppingHistory
    .map(l=>({...l,items:Array.isArray(l.items)?l.items:[]}))
    .filter(l=>l.items.length)
    .sort((a,b)=>String(b.date).localeCompare(String(a.date)));
}
function archiveBoughtShoppingList(only){
  const bought=only||(state.shopping&&state.shopping.items||[]).filter(i=>i.bought);
  if(!bought.length) return;
  state.shoppingHistory=Array.isArray(state.shoppingHistory)?state.shoppingHistory:[];
  const d=todayIso(); let trip=state.shoppingHistory.find(l=>l.date===d&&!String(l.id).startsWith('cat-'));
  if(!trip){ trip={id:uid(),key:'trip|'+d,date:d,items:[],total:0}; state.shoppingHistory.unshift(trip); }
  bought.forEach(i=>{ const paid=i.actualPrice||i.estPrice||0;
    if(!trip.items.some(x=>x.name===i.name&&x.qty===i.qty&&x.unit===i.unit&&x.actualPrice===paid))
      trip.items.push({name:i.name,qty:i.qty,unit:i.unit,estPrice:i.estPrice||0,actualPrice:paid}); });
  trip.total=trip.items.reduce((a,i)=>a+(i.actualPrice||i.estPrice||0),0);
  state.shoppingHistory=state.shoppingHistory.slice(0,30);
}
function safeChipQty(qty,unit){
  const q=Number(qty);
  const u=unit||'pcs';
  if(u==='g'||u==='ml'){
    if(!q||q<=5) return {qty:1,unit:u==='g'?'kg':'L',normalized:true};
    return {qty:q,unit:u,normalized:false};
  }
  return {qty:q>0?q:1,unit:u,normalized:false};
}
function shoppingSuggestions(query){
  const q=normalizeItemLabel(query);
  const seen=new Set(), out=[];
  const add=(name,qty,unit,amount,meta)=>{
    const sq=safeChipQty(qty,unit);
    const key=normalizeItemLabel(name)+'|'+sq.unit;
    if(!name || seen.has(key)) return;
    if(q && !normalizeItemLabel(name).includes(q)) return;
    seen.add(key); out.push({name,qty:sq.qty,unit:sq.unit,amount:sq.normalized?0:(amount||0),meta:meta||''});
  };
  [...(state.itemCatalog||[])].sort((a,b)=>(b.buyCount||0)-(a.buyCount||0)||
    String(b.lastPaidDate||'').localeCompare(String(a.lastPaidDate||'')))
    .forEach(c=>add(c.name,c.lastQty||1,c.unit,
      c.lastPricePerUnit?Math.round(c.lastPricePerUnit*(c.lastQty||1)):0,
      c.lastPricePerUnit?`last Rs ${fmtRs(c.lastPricePerUnit)}/${c.unit}`:'previous purchase'));
  previousShoppingLists().forEach(l=>l.items.forEach(i=>
    add(i.name,i.qty,i.unit,i.actualPrice||i.estPrice||0,'previous list')));
  return out.slice(0,6);
}

const SHOP_AISLES=[
 ['home','🧼 Household & Care',/(?:hair|body|coconut|amla|navratna|parachute)\s*oil|mosquito\s*coil|toilet\s*paper|dish\s*wash|hand\s*wash|washing\s*powder|sanitary\s*pad|gas\s*lighter|surf\s*excel|good\s*knight|dabur\s*red|\b(?:sabun|soap|surf|ariel|tide|ghadi|detergent|harpic|lizol|phenyl|vim|dettol|toothpaste|colgate|brush|shampoo|facewash|lotion|vaseline|boroplus|deodorant|perfume|razor|tissue|whisper|diaper|pampers|gas|cylinder|coil|battery|bulb|foil|matchbox|machis|agarbatti|scrubber|jhadu|kucho|mop)\b|साबुन|सर्फ|ग्यास|झाडु/i],
 ['spices','🌶 Spices, Oil & Pantry',/(?:ginger\s*garlic|garlic|ginger)\s*paste|peanut\s*butter|tata\s*salt|sendha\s*namak|sarso\s*tel|mustard\s*oil|\b(?:masala|everest|mdh|powder|ketchup|sauce|vinegar|achar|pickle|jam|honey|maha|tel|oil|ghee|salt|namak|nun|sugar|chini|shakkar|jaggery|gud|chaku|haldi|besar|turmeric|jeera|cumin|ajwain|saunf|hing|elaichi|laung|dalchini|pepper|marich|chiya|tea|coffee|horlicks|bournvita)\b|तेल|घिउ|नुन|नमक|चीनी|गुड|बेसार|मसला|जीरा|चिया|अचार|मह/i],
 ['snacks','🥤 Drinks & Snacks',/\b(?:chips|lays|kurkure|namkeen|bhujia|haldiram|papad|chocolate|cadbury|kitkat|juice|frooti|maaza|coke|pepsi|sprite|thums\s*up|limca|soda|bisleri|momo|samosa|biscuit|parle|britannia|oreo|cookie|cake|rusk|maggi|noodle|noodles|wai\s*wai|rara|chowmein|chau)\b|चाउचाउ|बिस्कुट|जुस|चकलेट/i],
 ['meat','🥩 Meat, Fish & Protein',/\b(?:chicken|murga|mutton|khasi|bakra|buff|pork|meat|masu|fish|machha|machhli|prawn|egg|eggs|anda|soya|soyabean|nutrela|tofu|whey|protein)\b|मासु|कुखुरा|खसी|माछा|अण्डा/i],
 ['dairy','🥛 Dairy & Bakery',/\b(?:dudh|doodh|milk|amul|sudha|ddc|dahi|curd|yogurt|lassi|paneer|khoya|butter|makkhan|cheese|cream|bread|pauroti|bun|toast)\b|दूध|दही|पनिर|मक्खन|पाउरोटी/i],
 ['nuts','🥜 Nuts, Seeds & Dry Fruits',/\b(?:pumpkin\s*seeds?|sunflower\s*seeds?|flax\s*seeds?|chia|sesame|til|badam|almond|kaju|cashew|pista|walnut|akhrot|kismis|raisin|khajur|dates|anjeer|fig|makhana|peanut|moongphali|chironji|seeds?)\b|बदाम|काजु|किसमिस|तिल|मखाना/i],
 ['fruits','🍎 Fruits',/\b(?:kera|kela|banana|apple|seb|syau|mango|aam|orange|suntala|grapes|angur|papaya|mewa|anar|pomegranate|watermelon|tarbuj|guava|amrud|lemon|nimbu|kagati|pineapple|bhuikatrahar|lichi|litchi|kiwi|pear|naspati|peach|aadu|plum|aalubakhada|fruit)\b|केरा|स्याउ|आँप|सुन्तला|अंगुर|मेवा|अनार|तरबुज|अम्बा|कागती/i],
 ['tarkari','🥦 Tarkari (Vegetables)',/\b(?:alu|aloo|potato|pyaj|pyaaj|onion|golbheda|tamatar|tomato|saag|palungo|palak|methi|banda|cabbage|cauli|gobi|bhindi|lauka|lauki|ghiya|nenua|matar|peas|carrot|gajar|mula|muli|radish|simi|beans|karela|parwal|parora|brinjal|baigan|bhanta|eggplant|capsicum|shimla|broccoli|mushroom|chyau|cucumber|kheera|kakro|pumpkin|kaddu|farsi|lasun|garlic|aduwa|adrak|ginger|khursani|mirchi|chilli|dhaniya|coriander|pudina|mint|tarkari|veg|vegetable)\b|आलु|प्याज|गोलभेडा|टमाटर|साग|अदुवा|लसुन|खुर्सानी|धनिया|तरकारी/i],
 ['grains','🌾 Dal & Grains',/\b(?:dal|daal|arhar|rahar|masoor|musuro|moong|mung|urad|chamal|chawal|rice|gehu|chiura|poha|aata|atta|aashirvaad|sattu|maida|suji|besan|daliya|chana|rajma|bhatmas|lentil|oats|pasta)\b|दाल|चामल|गहुँ|चिउरा|आटा|सत्तु|मैदा|सुजी|चना|राजमा/i],
 ['other','🧺 Other',null]];
function guessAisle(name,override){ if(override&&SHOP_AISLES.some(a=>a[0]===override)) return override; const hit=SHOP_AISLES.find(([, ,re])=>re&&re.test(String(name||''))); return hit?hit[0]:'other'; }
function aisleLabel(id){ const hit=SHOP_AISLES.find(a=>a[0]===id); return hit?hit[1]:'🧺 Other'; }
function parseQuickShopLine(raw){
  let text=String(raw||'').trim(); if(!text) return null;
  let qty=1,unit='pcs',estPrice=0,cur=null;
  const price=text.match(/\s(rs\.?|npr|inr|₹)?\s*([0-9][0-9,]{1,5})\s*$/i);
  if(price&&text.slice(0,price.index).trim()){ const sym=(price[1]||'').toLowerCase(); if(sym==='₹'||sym==='inr')cur='INR'; else if(sym)cur='NPR'; estPrice=parseInt(price[2].replace(/,/g,''),10)||0; text=text.slice(0,price.index).trim(); }
  const qu=text.match(/(\d+(?:\.\d+)?)\s*(kg|kilo|gram|gm|g|litre|liter|ltr|l|ml|pcs|pc|piece|pieces|pkt|pack|packet|dozen|doz|दर्जन)(?=\s|$)/i);
  if(qu){ qty=parseFloat(qu[1])||1; const u=qu[2].toLowerCase(); unit=u==='kilo'?'kg':(u==='gram'||u==='gm')?'g':['l','litre','liter','ltr'].includes(u)?'L':['pc','piece','pieces'].includes(u)?'pcs':['pack','packet'].includes(u)?'pkt':(u==='doz'||u==='दर्जन')?'dozen':u; text=(text.slice(0,qu.index)+' '+text.slice(qu.index+qu[0].length)).replace(/\s+/g,' ').trim(); }
  else { const lead=text.match(/^(\d+(?:\.\d+)?)\s+(.+)$/); if(lead){qty=parseFloat(lead[1])||1;text=lead[2].trim();} }
  const out={name:text||String(raw).trim(),qty,unit,estPrice}; if(cur)out.cur=cur; return out;
}
function guessShopExpenseCatId(cycle,itemName,aisle){
  if(!cycle||!cycle.fixed||!cycle.fixed.length) return '';
  if(itemName){ const key=normalizeItemLabel(itemName);
    const prev=state.cycles.flatMap(c=>(c.entries||[]).filter(e=>e.kind==='daily'&&normalizeItemLabel(e.label)===key&&e.categoryId).map(e=>{const f=(c.fixed||[]).find(x=>x.id===e.categoryId);return f?f.name:null;})).filter(Boolean).pop();
    if(prev){ const hit=cycle.fixed.find(f=>normalizeItemLabel(f.name)===normalizeItemLabel(prev)); if(hit)return hit.id; } }
  const re=aisle==='meat'?/meat|fitness|protein|gym|food|mess|grocer/i:aisle==='home'?/household|home|personal|clean|gas|grocer/i:/grocer|tarkari|kirana|household|mess|food/i;
  const hit=cycle.fixed.find(f=>re.test(f.name))||cycle.fixed.find(f=>/grocer|tarkari|kirana|household|mess|food/i.test(f.name));
  return hit?hit.id:'';
}
function quickPantryChips(){
  const out=[], seen=new Set();
  [...(state.itemCatalog||[])].sort((a,b)=>(b.buyCount||0)-(a.buyCount||0)).forEach(c=>{
    if(out.length<6&&c.name&&!seen.has(c.name.toLowerCase())){ seen.add(c.name.toLowerCase());
      const sq=safeChipQty(c.lastQty||1,c.unit||'pcs');
      out.push({name:c.name,qty:sq.qty,unit:sq.unit}); } });
  [['Dal',1,'kg'],['Chamal',5,'kg'],['Chini',1,'kg'],['Tel',1,'L'],['Dudh',1,'L'],['Anda',1,'dozen']]
    .forEach(([name,qty,unit])=>{ if(out.length<6&&!seen.has(name.toLowerCase())) out.push({name,qty,unit}); });
  return out;
}
function shopCurrency(){ return (state.shopping&&state.shopping.currency)==='INR'?'INR':'NPR'; }
function fmtShopAmt(i,npr,orig){ return i&&i.cur==='INR'&&orig?`₹${fmtRs(orig)} <span class="muted">(Rs ${fmtRs(npr)})</span>`:`Rs ${fmtRs(npr)}`; }
function shopTxt(){
  const ne=state.settings.lang==='ne';
  return ne ? {
    title:'किराना लिस्ट',current:'अहिले',previous:'अघिल्लो',rates:'दर',
    unpriced:n=>`+ ${n} को भाउ छैन`,picked:(d,tot)=>`${d}/${tot} छानियो`,
    bought:'किनिसकेको',clear:'हटाउने',reuse:'फेरि हाल्ने',selectAll:'सबै छान्ने',clearCart:'Cart खाली',
    add:'थप्ने',placeholder:'alu 2kg, pyaj 1kg · dudh 2L 220',searchRates:'सामान खोज्नुहोस्…',
    addToList:'+ लिस्टमा',checkout:'बिल बनाउने ✓',hideCart:'Cart लुकाउने',showCart:'Cart देखाउने',
    noItems:'लिस्ट खाली छ — माथि लेख्नुहोस् वा पेस्ट गर्नुहोस्।',
    noPrev:'अघिल्लो लिस्ट छैन — किनेको सामान यहाँ देखिन्छ।',
    noRates:'पहिला सामान किन्नुहोस् — दर यहाँ देखिन्छ।'
  } : {
    title:'Shopping list',current:'Current',previous:'Previous',rates:'Rates',
    unpriced:n=>`+ ${n} unpriced`,picked:(d,tot)=>`${d}/${tot} picked`,
    bought:'Bought',clear:'Clear',reuse:'Reuse',selectAll:'Select all',clearCart:'Clear cart',
    add:'Add',placeholder:'alu 2kg, pyaj 1kg · dudh 2L 220',searchRates:'Search item rates…',
    addToList:'+ List',checkout:'Checkout ✓',hideCart:'Hide cart',showCart:'Show cart',
    noItems:'List is clear — type, paste a list, or tap a staple.',
    noPrev:'No previous shopping list yet — bought items appear here.',
    noRates:'Buy items first — rate trends will appear here.'
  };
}
function parseBulkShopLines(raw){
  return String(raw||'').split(/[\n,;]+/).map(s=>s.trim()).filter(Boolean).map(parseQuickShopLine).filter(Boolean);
}
function shoppingEstimateSummary(items){
  const list=items||[];
  const knownEst=list.reduce((a,i)=>a+(i.estPrice||0),0);
  const missingCount=list.filter(i=>!i.estPrice).length;
  return {knownEst,missingCount,totalCount:list.length};
}

function healRateRecord(x){
  let qty=+x.qty||0, unit=x.unit||'pcs'; const paid=+x.paid||0;
  // Old entries: grams typed while unit stayed kg (700 kg for Rs 55) or kg typed as g.
  if((unit==='kg'||unit==='L')&&qty>=100&&paid>0&&paid/qty<2){ unit=unit==='kg'?'g':'ml'; }
  else if((unit==='g'||unit==='ml')&&qty>0&&qty<=2&&paid>0&&paid/qty>1000){ unit=unit==='g'?'kg':'L'; }
  return {qty,unit};
}
function rateFamily(u){ return u==='g'||u==='kg'?'wt':u==='ml'||u==='L'?'vol':(u||'pcs'); }
function rateStatsForItem(cat,fam){
  if(!cat||!Array.isArray(cat.history)||!cat.history.length) return null;
  const baseFor=u=>u==='g'?'kg':u==='ml'?'L':(u||'pcs');
  const rateOf=x=>{
    const u=healRateRecord({qty:x.qty,unit:x.unit||cat.unit||'pcs',paid:x.paid}).unit;
    const raw=x.paid&&x.qty?x.paid/x.qty:(x.perUnit||0);
    return (u==='g'||u==='ml')?raw*1000:raw;
  };
  let h=cat.history.slice().sort((a,b)=>String(a.date).localeCompare(String(b.date))); if(fam) h=h.filter(x=>rateFamily(healRateRecord({qty:x.qty,unit:x.unit||cat.unit||'pcs',paid:x.paid}).unit)===fam); if(!h.length) return null;
  const rates=h.map(rateOf).filter(v=>v>0); if(!rates.length) return null;
  const last=rates[rates.length-1], prev=rates.length>1?rates[rates.length-2]:null;
  const avg=rates.reduce((a,v)=>a+v,0)/rates.length;
  const min=Math.min(...rates), max=Math.max(...rates);
  const chg=prev?Math.round((last-prev)/prev*100):null;
  const unitLabel=baseFor(healRateRecord({qty:h[h.length-1].qty,unit:h[h.length-1].unit||cat.unit||'pcs',paid:h[h.length-1].paid}).unit);
  return {unitLabel,last,prev,avg,min,max,chg,history:h,rateOf};
}
function shopDisplayRate(cat, item){
  if(!cat||!item) return null;
  const stats=rateStatsForItem(cat);
  if(!stats) return null;
  const fam=u=>u==='g'||u==='kg'?'wt':u==='ml'||u==='L'?'vol':u;
  if(fam(item.unit)!==fam(stats.unitLabel)) return null;
  return {rate:Math.round(stats.last),unit:stats.unitLabel};
}
function recordCatalogPurchase(name, qty, unit, paid, shop){
  if(!name||!(paid>0)||!(qty>0)) return;
  state.itemCatalog=state.itemCatalog||[];
  let c=catalogItem(name);
  if(!c){ c={id:uid(),name,unit,buyCount:0,history:[]}; state.itemCatalog.push(c); }
  c.unit=unit; c.lastQty=qty; c.lastPricePerUnit=paid/qty; c.lastPaidDate=todayIso(); c.buyCount=(c.buyCount||0)+1;
  c.history=c.history||[];
  const rec={date:todayIso(),qty,unit,paid,perUnit:c.lastPricePerUnit};
  if(shop) rec.shop=String(shop).trim();
  c.history.push(rec);
}
function defaultShopCategory(cycle){
  if(!cycle||!cycle.fixed||!cycle.fixed.length) return null;
  const saved=state.shopping&&state.shopping.defaultCategoryId;
  if(saved){
    const byId=cycle.fixed.find(f=>f.id===saved);
    if(byId) return byId;
  }
  return cycle.fixed.find(f=>/grocer|kirana|tarkari|household|तरकारी|किराना/i.test(f.name))||null;
}
let shopRateQuery='';
let _refocusShopAdd=false;


function ratesPanel(){
  const tx=shopTxt();
  const q=normalizeItemLabel(shopRateQuery);
  const all=(state.itemCatalog||[]).filter(c=>(c.history||[]).length);
  const cats=all.filter(c=>!q||normalizeItemLabel(c.name).includes(q))
    .sort((a,b)=>String(b.lastPaidDate||'').localeCompare(String(a.lastPaidDate||'')));
  const search=`<input id="shopRateSearch" type="search" autocomplete="off" placeholder="${esc(tx.searchRates)}" value="${esc(shopRateQuery)}" style="margin-bottom:10px">`;
  if(!all.length) return `<div class="empty">${esc(tx.noRates)}</div>`;
  const cards=cats.length?cats.flatMap(c=>[...new Set((c.history||[]).map(x=>rateFamily(healRateRecord({qty:x.qty,unit:x.unit||c.unit||'pcs',paid:x.paid}).unit)))].map(fam=>{
    const st=rateStatsForItem(c,fam); if(!st) return '';
    const max=Math.max(...st.history.map(x=>st.rateOf(x)),0.001);
    const bars=st.history.slice(-6).map(x=>`<span title="${esc(x.date)}" style="display:inline-block;width:14px;margin-right:3px;border-radius:4px 4px 0 0;background:${x===st.history[st.history.length-1]?'var(--orange)':'var(--green)'};height:${Math.max(6,Math.round(st.rateOf(x)/max*44))}px"></span>`).join('');
    const chgTxt=st.chg===null?'first record':(st.chg>0?`▲ ${st.chg}% vs last`:st.chg<0?`▼ ${Math.abs(st.chg)}% vs last`:'same as last');
    return `<section class="card shop-rate-card">
      <div class="row-between" style="border:0;padding:0;align-items:center">
        <div style="min-width:0"><b>${esc(c.name)}</b><div class="muted" style="font-size:12.5px">${chgTxt}</div></div>
        <div style="text-align:right;display:flex;align-items:center;gap:8px;flex:none">
          <strong style="white-space:nowrap">Rs ${fmtRs(Math.round(st.last))}/${esc(st.unitLabel)}</strong>
          <button type="button" class="btn secondary small" data-rate-add="${esc(c.id)}" style="padding:5px 10px;font-size:12px;white-space:nowrap">${esc(tx.addToList)}</button>
        </div>
      </div>
      <div class="shop-rate-pills">
        <span>Min <b>Rs ${fmtRs(Math.round(st.min))}</b></span>
        <span>Avg <b>Rs ${fmtRs(Math.round(st.avg))}</b></span>
        <span>Max <b>Rs ${fmtRs(Math.round(st.max))}</b></span>
      </div>
      <div style="display:flex;align-items:flex-end;margin:10px 0">${bars}</div>
      ${st.history.slice().reverse().slice(0,5).map(x=>`<div class="kv" style="padding:6px 0;font-size:13px"><span>${esc(fmtBs(x.date,state.settings.lang))} · ${healRateRecord({qty:x.qty,unit:x.unit||c.unit||'',paid:x.paid}).qty} ${esc(healRateRecord({qty:x.qty,unit:x.unit||c.unit||'',paid:x.paid}).unit)}${x.shop?` · <span class="muted">${esc(x.shop)}</span>`:''}</span><b>Rs ${fmtRs(Math.round(st.rateOf(x)))}/${esc(st.unitLabel)} <span class="muted">(Rs ${fmtRs(x.paid||0)})</span></b></div>`).join('')}
    </section>`;
  })).join(''):`<div class="empty">—</div>`;
  return `${search}${cards}`;
}
function openItemHistoryModal(itemName){
  const cat=catalogItem(itemName);
  const st=rateStatsForItem(cat);
  openModal(`<h2>${esc(itemName)} — price history</h2>
    ${st?`<div class="shop-rate-pills" style="margin-bottom:10px">
      <span>Min <b>Rs ${fmtRs(Math.round(st.min))}/${esc(st.unitLabel)}</b></span>
      <span>Avg <b>Rs ${fmtRs(Math.round(st.avg))}/${esc(st.unitLabel)}</b></span>
      <span>Max <b>Rs ${fmtRs(Math.round(st.max))}/${esc(st.unitLabel)}</b></span>
    </div>
    ${st.history.slice().reverse().map(h=>`<div class="kv"><span>${esc(fmtBs(h.date,state.settings.lang))} · ${healRateRecord({qty:h.qty,unit:h.unit||cat.unit||'',paid:h.paid}).qty} ${esc(healRateRecord({qty:h.qty,unit:h.unit||cat.unit||'',paid:h.paid}).unit)}${h.shop?` · ${esc(h.shop)}`:''}</span><b>Rs ${fmtRs(Math.round(st.rateOf(h)))}/${esc(st.unitLabel)} <span class="muted">(Rs ${fmtRs(h.paid||0)})</span></b></div>`).join('')}`
    :'<p class="muted">No purchases recorded yet. Mark it bought and its rate will be remembered.</p>'}
    <button class="btn block" type="button" id="histClose" style="margin-top:14px">Close</button>`);
  $('#histClose').onclick=closeModal;
}
function openShopItemSheet(item){
  const cat=catalogItem(item.name);
  const dr=shopDisplayRate(cat,item);
  openModal(`<h2>${esc(item.name)}</h2>
    <p class="muted">${item.qty} ${esc(item.unit)}${item.estPrice?' · ~Rs '+fmtRs(item.estPrice):''}${dr?' · last Rs '+fmtRs(dr.rate)+'/'+esc(dr.unit):''}</p>
    <button class="btn block" type="button" id="lpEdit">Edit item</button>
    ${!item.bought?`<button class="btn secondary block" type="button" id="lpPaid" style="margin-top:10px">Mark bought (already paid)</button>
    <button class="btn secondary block" type="button" id="lpRem" style="margin-top:10px">${item.remind?'Remove reminder':'Pin reminder 🔔'}</button>`:''}
    <button class="btn secondary block" type="button" id="lpHist" style="margin-top:10px">Price history</button>
    <button class="btn secondary block" type="button" id="lpCopy" style="margin-top:10px">Copy</button>
    <button class="btn danger block" type="button" id="lpDel" style="margin-top:10px">Remove from list</button>
    <button class="btn secondary block" type="button" id="lpClose" style="margin-top:10px">Close</button>`);
  $('#lpClose').onclick=closeModal;
  $('#lpEdit').onclick=()=>openShoppingEditModal(item,false);
  const lr=$('#lpRem'); if(lr) lr.onclick=()=>{ item.remind=!item.remind; saveState(); closeModal(); render(); toast(item.remind?'🔔 Reminder pinned':'Reminder removed'); };
  const lp=$('#lpPaid'); if(lp) lp.onclick=()=>{
    const paid=item.actualPrice||item.estPrice||0;
    item.bought=true; item.inCart=false; item.actualPrice=paid;
    if(paid>0) recordCatalogPurchase(item.name,item.qty,item.unit,paid,item.shop);
    archiveBoughtShoppingList([item]);
    saveState(); closeModal(); render(); toast('Marked bought (no expense added)');
  };
  $('#lpCopy').onclick=()=>copyText(item.name+' '+item.qty+' '+item.unit+(item.estPrice?' ~Rs '+fmtRs(item.estPrice):''));
  $('#lpHist').onclick=()=>openItemHistoryModal(item.name);
  $('#lpDel').onclick=()=>{
    const idx=state.shopping.items.findIndex(x=>x.id===item.id);
    if(idx<0) return;
    const [r]=state.shopping.items.splice(idx,1);
    saveState(); closeModal(); render();
    toast(t().deleted,t().undo,()=>{ state.shopping.items.splice(idx,0,r); saveState(); render(); });
  };
}
function fmtEstBadge(sum, cur){
  const tx=shopTxt();
  if(!sum.totalCount) return 'Rs 0';
  if(sum.knownEst<=0 && sum.missingCount>0) return `${sum.missingCount} unpriced`;
  const main=cur==='INR'?`~₹${fmtRs(Math.round(sum.knownEst/INR_TO_NPR))} <small>(Rs ${fmtRs(sum.knownEst)})</small>`:`~Rs ${fmtRs(sum.knownEst)}`;
  return sum.missingCount>0?`${main} <small>${esc(tx.unpriced(sum.missingCount))}</small>`:main;
}
function shoppingPanel(){
  state.shopping=state.shopping||{items:[]};
  if(!Array.isArray(state.shopping.items)) state.shopping.items=[];
  state.shopping.mode=state.shopping.mode||'cart';
  if(state.shopping.groupByAisle===undefined) state.shopping.groupByAisle=true;
  state.shoppingHistory=state.shoppingHistory||[]; state.itemCatalog=state.itemCatalog||[];
  const sh=state.shopping, tx=shopTxt(), items=sh.items, open=items.filter(i=>!i.bought), bought=items.filter(i=>i.bought);
  const inCart=open.filter(i=>i.inCart);
  const visibleOpen=(sh.mode==='cart'&&sh.hideInCart)?open.filter(i=>!i.inCart):open;
  const previous=previousShoppingLists();
  const estSum=shoppingEstimateSummary(open);
  const spent=bought.reduce((a,i)=>a+(i.actualPrice||i.estPrice||0),0);
  const done=bought.length+(sh.mode==='cart'?inCart.length:0);
  const pct=items.length?Math.round(done/items.length*100):0;
  const cycle=activeCycle();
  const gcat=defaultShopCategory(cycle);
  const gspent=gcat?cycle.entries.filter(e=>e.kind==='daily'&&e.categoryId===gcat.id).reduce((a,e)=>a+e.amount,0):0;
  const gremain=gcat?Math.max(0,(gcat.amount||0)-gspent):null;
  const row=i=>{
    const cat=catalogItem(i.name);
    const dr=shopDisplayRate(cat,i);
    const checked=i.bought||(sh.mode==='cart'&&i.inCart);
    const hike=priceHike(cat);
    return `<div class="entry ${checked?'shop-checked':''}" data-shop-row="${i.id}">
      <button type="button" data-shop-tick="${i.id}" aria-label="Tick item" class="shop-check ${i.bought?'on':checked?'sel':''}">${checked?'✓':''}</button>
      <div class="shop-row-main">
        <button type="button" class="shop-name-btn ${i.bought?'bought':''}" data-shop-hist="${esc(i.name)}">${i.remind?'<span aria-label="Reminder">🔔 </span>':''}<b>${esc(i.name)}</b>${hike}</button>
        <div class="muted shop-row-meta"><button type="button" data-shop-qty="${i.id}">${i.qty} ${esc(i.unit)}</button>${i.estPrice?` · ~${fmtShopAmt(i,i.estPrice,i.estOriginal)}`:''}${dr?` · last Rs ${fmtRs(dr.rate)}/${esc(dr.unit)}`:''}</div>
      </div>
      ${i.bought
        ? `<div class="shop-row-right"><b>${fmtShopAmt(i,i.actualPrice||i.estPrice||0,i.actualOriginal||i.estOriginal)}</b><button type="button" class="shop-more-btn" data-shop-more="${i.id}" aria-label="Item options">⋮</button></div>`
        : `<div class="shop-row-right"><div class="shop-stepper"><button type="button" data-shop-minus="${i.id}" class="shop-step" aria-label="Decrease">−</button><button type="button" data-shop-plus="${i.id}" class="shop-step" aria-label="Increase">+</button></div><button type="button" class="shop-more-btn" data-shop-more="${i.id}" aria-label="Item options">⋮</button></div>`}
    </div>`;
  };
  const header=`<div class="shop-header">
      <h1>${esc(tx.title)}</h1>
      <div class="shop-header-actions">
        <button type="button" id="shopShareTop" class="ghost-btn shop-hdr-btn" aria-label="Share list">↗</button>
        <button type="button" id="shopOpts" class="ghost-btn shop-hdr-btn" aria-label="Shopping options">⋯</button>
      </div>
    </div>
    <div class="seg shop-seg" role="tablist" aria-label="Shopping list tabs">
      <button type="button" data-shop-tab="current" class="${shoppingTab==='current'?'active':''}">${esc(tx.current)}${open.length?' · '+open.length:''}</button>
      <button type="button" data-shop-tab="previous" class="${shoppingTab==='previous'?'active':''}">${esc(tx.previous)}</button>
      <button type="button" data-shop-tab="rates" class="${shoppingTab==='rates'?'active':''}">${esc(tx.rates)}</button>
    </div>`;
  const previousHtml=previous.length?previous.map((list,li)=>`
    <div class="shop-prev-list">
      <div class="row-between" style="border:0;padding:0 0 8px"><b>${esc(fmtBs(list.date,state.settings.lang))}</b>
        <span class="muted">${list.items.length} item${list.items.length===1?'':'s'} · Rs ${fmtRs(list.total||list.items.reduce((a,i)=>a+(i.actualPrice||i.estPrice||0),0))}</span></div>
      ${list.items.map((i,ii)=>`<div class="kv"><span>${esc(i.name)} <span class="muted">· ${i.qty} ${esc(i.unit)}</span></span>
        <span style="display:flex;align-items:center;gap:8px"><b>${(i.actualPrice||i.estPrice)?fmtShopAmt(i,i.actualPrice||i.estPrice,i.actualOriginal||i.estOriginal):''}</b>
        <button type="button" class="btn secondary small" data-shop-prev-add="${li}:${ii}">+ ${esc(tx.add)}</button></span></div>`).join('')}
      <button type="button" class="btn secondary block" data-shop-prev-addall="${li}" style="margin-top:8px">Add all to current list</button>
    </div>`).join('')
    :`<div class="empty">${esc(tx.noPrev)}</div>`;
  if(shoppingTab==='previous') return `<div>${header}${previousHtml}</div>`;
  if(shoppingTab==='rates') return `<div>${header}${ratesPanel()}</div>`;
  let openHtml='';
  if(!visibleOpen.length){
    openHtml=open.length&&sh.hideInCart
      ? `<div class="empty">All remaining items are in your cart ✓</div>`
      : `<div class="empty">🧺 ${esc(tx.noItems)}</div>`;
  } else if(sh.groupByAisle){
    openHtml=SHOP_AISLES.map(([id])=>{ const list=visibleOpen.filter(i=>guessAisle(i.name,i.aisle)===id);
      return list.length?`<div class="shop-aisle">${aisleLabel(id)} <span class="muted">· ${list.length}</span></div><div class="shop-group">${list.map(row).join('')}</div>`:''; }).join('');
  } else openHtml=`<div class="shop-group">${visibleOpen.map(row).join('')}</div>`;
  const inrSpent=cycle?cycle.entries.filter(e=>e.kind==='daily'&&e.currency==='INR').reduce((a,e)=>a+(e.originalAmount||0),0):0;
  const subParts=[esc(tx.picked(done,items.length))];
  if(gcat&&gcat.amount) subParts.push(`${esc(gcat.name)}: ${gremain>0?'Rs '+fmtRs(gremain)+' left':'finished'}${estSum.knownEst>gremain?' (over Rs '+fmtRs(estSum.knownEst-gremain)+')':''}`);
  if(inrSpent) subParts.push(`INR cycle ₹${fmtRs(inrSpent)}`);
  return `<div>
    ${header}
    <div class="shop-hero">
      <div class="shop-hero-top">
        <div class="shop-hero-amt">${fmtEstBadge(estSum,shopCurrency())}</div>
        <div class="shop-cur-pill">
          <button type="button" data-shop-cur="NPR" class="${shopCurrency()==='NPR'?'active':''}">NPR</button>
          <button type="button" data-shop-cur="INR" class="${shopCurrency()==='INR'?'active':''}">INR</button>
        </div>
      </div>
      <div class="shop-progress"><div style="width:${pct}%"></div></div>
      <div class="shop-hero-sub">${subParts.join(' · ')}</div>
    </div>
    <form id="shopAddForm">
      <div class="shop-quick"><input id="shopAdd" type="text" placeholder="${esc(tx.placeholder)}" autocomplete="off">
      <button type="button" id="shopManualBtn" aria-label="Manual quantity options">⚙</button>
      <button class="btn" type="submit">${esc(tx.add)}</button></div>
      <div id="shopSuggest" class="shop-suggest" aria-live="polite"></div>
      <div id="shopManual" hidden>
        <div class="form-grid" style="margin-top:8px">
          <input autocomplete="off" id="shopQty" type="number" inputmode="decimal" step="0.5" min="0.5" value="1" aria-label="Quantity">
          <select id="shopUnit" aria-label="Unit"><option value="kg">kg</option><option value="g">gram</option><option value="pcs" selected>pcs</option><option value="pkt">pkt</option><option value="L">litre</option><option value="ml">ml</option><option value="dozen">dozen</option></select>
        </div>
        <input autocomplete="off" id="shopEst" type="number" inputmode="numeric" placeholder="Amount ${shopCurrency()==='INR'?'₹':'Rs'} (optional)" style="margin-top:8px">
      </div>
    </form>
    ${(open.length&&sh.mode==='cart')?`<div class="shop-toolbar">
      <button type="button" class="chip" id="shopSelectAll">${esc(inCart.length===open.length?tx.clearCart:tx.selectAll)}</button>
      ${inCart.length?`<button type="button" class="chip" id="shopHideCart">${esc(sh.hideInCart?tx.showCart:tx.hideCart)} (${inCart.length})</button>`:''}
    </div>`:''}
    <div class="shop-pantry" id="shopPantry"${open.length?' hidden':''}>${quickPantryChips().map((c,i)=>`<button type="button" class="chip" data-pantry="${i}">+ ${esc(c.name)} <small>${c.qty} ${esc(c.unit)}</small></button>`).join('')}</div>
    ${(()=>{const hints=lowStockHints(state.itemCatalog,items,todayIso()); return hints.length?`<div class="shop-hints"><div class="muted" style="font-size:12px;margin-bottom:4px">Running low?</div><div class="shop-pantry" style="padding:2px 0">${hints.map((h,i)=>`<button type="button" class="chip" data-lowstock="${i}">+ ${esc(h.name)} <small>${h.daysSince}d ago</small></button>`).join('')}</div></div>`:'';})()}
    ${openHtml}
    ${bought.length?`<div class="shop-bought-head"><button type="button" id="shopBoughtToggle">${esc(tx.bought)} · ${bought.length} · Rs ${fmtRs(spent)} ${sh.boughtOpen?'▾':'▸'}</button>
      <span class="shop-bought-actions"><button type="button" class="btn secondary small" id="shopReuse">${esc(tx.reuse)}</button>
      <button type="button" class="btn secondary small" id="shopClear">${esc(tx.clear)}</button></span></div>
      ${sh.boughtOpen?`<div class="shop-group">${bought.map(row).join('')}</div>`:''}`:''}
    ${inCart.length?'<div style="height:132px"></div>':''}
  </div>`;
}
function addShoppingItem(name,qty,unit,estPrice,cur,opts){
  shoppingTab='current';
  state.shopping=state.shopping||{items:[]};
  const cat=catalogItem(name);
  const useCur=cur||'NPR';
  const est=estPrice?toNpr(estPrice,useCur):(cat&&cat.lastPricePerUnit&&cat.unit===unit?Math.round(cat.lastPricePerUnit*qty):0);
  const estOrig=useCur==='INR'?(estPrice||Math.round(est/INR_TO_NPR)):0;
  const ex=state.shopping.items.find(i=>!i.bought&&normalizeItemLabel(i.name)===normalizeItemLabel(name)&&i.unit===unit);
  let target=ex;
  if(ex){ ex.qty=Math.round((ex.qty+qty)*100)/100; ex.estPrice=est?(ex.estPrice||0)+est:ex.estPrice; if(ex.cur==='INR') ex.estOriginal=Math.round((ex.estPrice||0)/INR_TO_NPR); }
  else { target={id:uid(),name,qty,unit,estPrice:est,cur:useCur,estOriginal:estOrig,bought:false}; state.shopping.items.push(target); }
  if(opts&&opts.keepFocus) _refocusShopAdd=true;
  saveState(); render();
  return target;
}
function openShoppingEditModal(item,focusQty){
  const units=[['kg','kg'],['g','gram'],['pcs','pcs'],['pkt','pkt'],['L','litre'],['ml','ml'],['dozen','dozen']];
  openModal(`<h2>Edit item</h2>
    <form id="shopEditForm">
      <label for="seName">Item name</label>
      <input autocomplete="off" id="seName" type="text" required value="${esc(item.name)}">
      <div class="form-grid">
        <div><label for="seQty">Quantity</label><input autocomplete="off" id="seQty" type="number" inputmode="decimal" min="0.01" step="any" required value="${item.qty}"></div>
        <div><label for="seUnit">Unit</label><select id="seUnit">${units.map(([v,l])=>`<option value="${v}" ${item.unit===v?'selected':''}>${l}</option>`).join('')}</select></div>
      </div>
      <label for="seAisle">Category / aisle</label><select id="seAisle">${SHOP_AISLES.map(([id,lbl])=>`<option value="${id}" ${guessAisle(item.name,item.aisle)===id?'selected':''}>${lbl}</option>`).join('')}</select><label for="seAmount">Amount <span class="muted">(blank = later)</span></label>
      <div class="form-grid"><input autocomplete="off" id="seAmount" type="number" inputmode="numeric" min="0" value="${(item.cur==='INR'?item.estOriginal:item.estPrice)||''}" placeholder="Optional">
      <select id="seCur" aria-label="Currency"><option value="NPR" ${(item.cur||shopCurrency())!=='INR'?'selected':''}>NPR</option><option value="INR" ${(item.cur||shopCurrency())==='INR'?'selected':''}>INR</option></select></div>
      <p class="muted" id="seCurConv"></p>
      <p class="muted" id="seError" role="alert"></p>
      <div class="row" style="margin-top:14px">
        <button class="btn secondary" type="button" id="seCancel">Cancel</button>
        <button class="btn" type="submit" id="seSave">Save</button>
      </div>
    </form>`);
  $('#seCancel').onclick=closeModal; bindConversion('seAmount','seCur');
  setTimeout(()=>{ const el=focusQty?$('#seQty'):$('#seName'); if(el){el.focus({preventScroll:true}); el.select();} },50);
  $('#shopEditForm').onsubmit=e=>{
    e.preventDefault();
    const btn=$('#seSave'); if(btn.disabled) return;
    const name=$('#seName').value.trim();
    const qty=parseFloat($('#seQty').value);
    const amountRaw=$('#seAmount').value;
    if(!name||!(qty>0)){ $('#seError').textContent='Enter item name and a quantity above 0.'; return; }
    btn.disabled=true;
    const pickedAisle=$('#seAisle').value; item.aisle=pickedAisle===guessAisle(name)?null:pickedAisle; item.name=name; item.qty=Math.round(qty*100)/100; item.unit=$('#seUnit').value;
    const amt=amountRaw===''?0:Math.max(0,parseInt(amountRaw,10)||0);
    item.cur=$('#seCur').value; item.estOriginal=item.cur==='INR'?amt:0; item.estPrice=toNpr(amt,item.cur);
    saveState(); closeModal(); render(); toast('Item updated');
  };
}
function shareShoppingList(){
  const txt='Shopping list:\n'+state.shopping.items.filter(i=>!i.bought).map(i=>`☐ ${i.name} — ${i.qty} ${i.unit}`).join('\n');
  if(navigator.share){ navigator.share({title:'Shopping list',text:txt}).catch(()=>{}); return; }
  copyText(txt);
}
function bindShopping(){
  document.querySelectorAll('[data-shop-tab]').forEach(b=>b.onclick=()=>{ shoppingTab=b.dataset.shopTab; render(); });
  const rSearch=$('#shopRateSearch');
  if(rSearch){
    rSearch.oninput=e=>{
      shopRateQuery=e.target.value;
      const pos=e.target.selectionStart||shopRateQuery.length;
      render();
      const next=$('#shopRateSearch');
      if(next){ next.focus({preventScroll:true}); try{ next.setSelectionRange(pos,pos); }catch(_){} }
    };
  }
  document.querySelectorAll('[data-rate-add]').forEach(b=>b.onclick=()=>{
    const c=(state.itemCatalog||[]).find(x=>x.id===b.dataset.rateAdd);
    if(!c) return;
    addShoppingItem(c.name,c.lastQty||1,c.unit||'pcs',0,'NPR');
    toast(`Added ${c.name} to list`);
  });
  document.querySelectorAll('[data-shop-prev-add]').forEach(b=>b.onclick=()=>{
    const [li,ii]=b.dataset.shopPrevAdd.split(':').map(Number);
    const i=previousShoppingLists()[li]&&previousShoppingLists()[li].items[ii]; if(!i)return;
    const prevCur=i.cur==='INR'?'INR':'NPR';
    const prevAmt=prevCur==='INR'?(i.actualOriginal||i.estOriginal||Math.round((i.actualPrice||i.estPrice||0)/INR_TO_NPR)):(i.actualPrice||i.estPrice||0);
    shoppingTab='current'; addShoppingItem(i.name,i.qty||1,i.unit||'pcs',prevAmt,prevCur);
  });
  document.querySelectorAll('[data-shop-prev-addall]').forEach(b=>b.onclick=()=>{
    const list=previousShoppingLists()[Number(b.dataset.shopPrevAddall)]; if(!list)return;
    shoppingTab='current';
    list.items.forEach(i=>{
      const cat=catalogItem(i.name);
      const prevCur=i.cur==='INR'?'INR':'NPR';
      const est=i.actualPrice||i.estPrice||(cat&&cat.lastPricePerUnit&&cat.unit===i.unit?Math.round(cat.lastPricePerUnit*(i.qty||1)):0);
      const estOrig=prevCur==='INR'?(i.actualOriginal||i.estOriginal||Math.round(est/INR_TO_NPR)):0;
      const ex=state.shopping.items.find(x=>!x.bought&&normalizeItemLabel(x.name)===normalizeItemLabel(i.name)&&x.unit===i.unit);
      if(ex){ ex.qty=Math.round((ex.qty+(i.qty||1))*100)/100; ex.estPrice=(ex.estPrice||0)+est; if(ex.cur==='INR') ex.estOriginal=Math.round((ex.estPrice||0)/INR_TO_NPR); }
      else state.shopping.items.push({id:uid(),name:i.name,qty:i.qty||1,unit:i.unit||'pcs',estPrice:est,cur:prevCur,estOriginal:estOrig,bought:false});
    });
    saveState(); render(); toast('Previous list added');
  });
  document.querySelectorAll('[data-shop-cur]').forEach(b=>b.onclick=()=>{ state.shopping.currency=b.dataset.shopCur; saveState(); render(); });
  const sa=$('#shopSelectAll'); if(sa) sa.onclick=()=>{
    const open=state.shopping.items.filter(i=>!i.bought);
    const allIn=open.length>0&&open.every(i=>i.inCart);
    open.forEach(i=>{ i.inCart=!allIn; });
    saveState(); render();
  };
  const hc=$('#shopHideCart'); if(hc) hc.onclick=()=>{ state.shopping.hideInCart=!state.shopping.hideInCart; saveState(); render(); };
  const bt=$('#shopBoughtToggle'); if(bt) bt.onclick=()=>{ state.shopping.boughtOpen=!state.shopping.boughtOpen; saveState(); render(); };
  document.querySelectorAll('[data-pantry]').forEach(b=>b.onclick=()=>{ const c=quickPantryChips()[Number(b.dataset.pantry)]; if(c) addShoppingItem(c.name,c.qty,c.unit,0); });
  document.querySelectorAll('[data-lowstock]').forEach(b=>b.onclick=()=>{ const h=lowStockHints(state.itemCatalog,state.shopping.items,todayIso())[Number(b.dataset.lowstock)]; if(h) addShoppingItem(h.name,h.qty,h.unit,0); });
  const mb=$('#shopManualBtn'); if(mb) mb.onclick=()=>{ const m=$('#shopManual'); if(m) m.hidden=!m.hidden; };
  const shTop=$('#shopShareTop'); if(shTop) shTop.onclick=shareShoppingList;
  const optsBtn=$('#shopOpts'); if(optsBtn) optsBtn.onclick=()=>{
    const sh2=state.shopping, cycle=activeCycle();
    openModal(`<h2>Shopping options</h2>
      <p class="muted">Checkout mode</p><div class="shop-mode dark"><button type="button" data-opt-mode="cart" class="${sh2.mode==='cart'?'active':''}">Single bill</button><button type="button" data-opt-mode="each" class="${sh2.mode==='each'?'active':''}">Per item</button></div>
      <p class="muted" style="margin-top:14px">Currency</p><div class="shop-mode dark"><button type="button" data-opt-cur="NPR" class="${shopCurrency()==='NPR'?'active':''}">NPR</button><button type="button" data-opt-cur="INR" class="${shopCurrency()==='INR'?'active':''}">INR · 1=1.6</button></div>
      <label for="optDefCat">Default budget category</label>
      <select id="optDefCat"><option value="">Auto-detect (Groceries / Kirana)</option>${(cycle?cycle.fixed:[]).map(f=>`<option value="${f.id}" ${sh2.defaultCategoryId===f.id?'selected':''}>${esc(f.name)}</option>`).join('')}</select>
      <button class="btn secondary block" type="button" id="optAisles" style="margin-top:14px">Group by aisle: ${sh2.groupByAisle?'On':'Off'}</button>
      <button class="btn secondary block" type="button" id="optShare" style="margin-top:10px">Share list</button>
      <button class="btn secondary block" type="button" id="optPdf" style="margin-top:10px">Shopping PDF</button>
      <button class="btn block" type="button" id="optClose" style="margin-top:10px">Done</button>`);
    document.querySelectorAll('[data-opt-mode]').forEach(b=>b.onclick=()=>{ state.shopping.mode=b.dataset.optMode; saveState(); closeModal(); render(); });
    document.querySelectorAll('[data-opt-cur]').forEach(b=>b.onclick=()=>{ state.shopping.currency=b.dataset.optCur; saveState(); closeModal(); render(); });
    $('#optDefCat').onchange=e=>{ state.shopping.defaultCategoryId=e.target.value||null; saveState(); render(); };
    $('#optAisles').onclick=()=>{ state.shopping.groupByAisle=!state.shopping.groupByAisle; saveState(); closeModal(); render(); };
    $('#optClose').onclick=closeModal;
    $('#optShare').onclick=shareShoppingList;
    $('#optPdf').onclick=()=>{ const rows=state.shopping.items.map(i=>({date:todayIso(),label:i.name+'  '+i.qty+' '+i.unit+(i.bought?'  (bought)':''),amount:i.actualPrice||i.estPrice||0,kind:'daily'}));
      downloadStatementPdf('aaja-kati-shopping-'+todayIso()+'.pdf',rows,todayIso(),todayIso(),rows.reduce((a,r)=>a+r.amount,0)); toast('Shopping PDF generated'); };
  };
  const addInp=$('#shopAdd');
  if(addInp && _refocusShopAdd){ _refocusShopAdd=false; setTimeout(()=>addInp.focus({preventScroll:true}),30); }
  const form=$('#shopAddForm'); if(!form) return;
  const renderSuggestions=(forceShow)=>{
    const box=$('#shopSuggest'); if(!box) return;
    const inp=$('#shopAdd');
    const q=inp.value.trim();
    const active=Boolean(forceShow||q||document.activeElement===inp);
    if(!active){ box.innerHTML=''; return; }
    const list=shoppingSuggestions(inp.value);
    box.innerHTML=list.length?`<div class="muted" style="font-size:12px;margin:8px 2px 6px">Tap to add from history</div>
      <div class="chips" style="margin-top:0">${list.map((x,i)=>`<button type="button" class="chip" data-shop-suggest="${i}">+ ${esc(x.name)} <small>${x.qty} ${esc(x.unit)}${x.amount?' · ~Rs '+fmtRs(x.amount):''}</small></button>`).join('')}</div>`:'';
    box.querySelectorAll('[data-shop-suggest]').forEach(btn=>btn.onclick=()=>{
      const x=list[Number(btn.dataset.shopSuggest)]; if(!x)return;
      const amt=x.amount?(shopCurrency()==='INR'?Math.round(x.amount/INR_TO_NPR):x.amount):0;
      const added=addShoppingItem(x.name,x.qty,x.unit,amt,shopCurrency(),{keepFocus:true});
      toast(`Added ${x.name}`,'Edit',()=>openShoppingEditModal(added,false));
    });
  };
  $('#shopAdd').addEventListener('input',()=>renderSuggestions(true));
  $('#shopAdd').addEventListener('focus',()=>renderSuggestions(true));
  $('#shopAdd').addEventListener('blur',()=>{ setTimeout(()=>{ const el=$('#shopAdd'); if(el&&!el.value.trim()&&document.activeElement!==el) renderSuggestions(false); },180); });
  $('#shopAdd').addEventListener('paste',e=>{
    const text=(e.clipboardData||window.clipboardData)?.getData('text')||'';
    if(/[\r\n]/.test(text)){
      e.preventDefault();
      const cleaned=text.split(/[\r\n]+/).map(s=>s.trim()).filter(Boolean).join(', ');
      const el=$('#shopAdd');
      const start=el.selectionStart??el.value.length, end=el.selectionEnd??el.value.length;
      el.value=el.value.slice(0,start)+cleaned+el.value.slice(end);
      renderSuggestions(true);
    }
  });
  renderSuggestions(false);
  form.onsubmit=e=>{
    e.preventDefault(); const txt=$('#shopAdd').value.trim(); if(!txt)return;
    const manual=$('#shopManual')&&!$('#shopManual').hidden;
    if(manual){
      addShoppingItem(txt,parseFloat($('#shopQty').value)||1,$('#shopUnit').value,parseInt($('#shopEst').value,10)||0,shopCurrency(),{keepFocus:true});
      return;
    }
    const parsed=parseBulkShopLines(txt);
    if(parsed.length>1){
      parsed.forEach(q=>addShoppingItem(q.name,q.qty,q.unit,q.estPrice,q.cur||shopCurrency()));
      toast(`Added ${parsed.length} items`);
    } else if(parsed.length===1){
      const q=parsed[0];
      addShoppingItem(q.name,q.qty,q.unit,q.estPrice,q.cur||shopCurrency(),{keepFocus:true});
    }
  };
  document.querySelectorAll('[data-shop-qty]').forEach(b=>b.onclick=()=>{ const i=state.shopping.items.find(x=>x.id===b.dataset.shopQty); if(i) openShoppingEditModal(i,true); });
  document.querySelectorAll('[data-shop-plus],[data-shop-minus]').forEach(b=>b.onclick=()=>{ const i=state.shopping.items.find(x=>x.id===(b.dataset.shopPlus||b.dataset.shopMinus)); if(!i)return;
    const step=(i.unit==='gram'||i.unit==='g'||i.unit==='ml')?50:(i.unit==='pcs'||i.unit==='pkt'||i.unit==='dozen')?1:0.5;
    const oldQty=i.qty||1; i.qty=Math.max(step,Math.round(((i.qty||1)+(b.dataset.shopPlus?step:-step))*100)/100);
    if(i.estPrice){i.estPrice=Math.round(i.estPrice*i.qty/oldQty); if(i.cur==='INR')i.estOriginal=Math.round(i.estPrice/INR_TO_NPR);}
    saveState(); render(); });
  document.querySelectorAll('[data-shop-more]').forEach(b=>b.onclick=()=>{ const i=state.shopping.items.find(x=>x.id===b.dataset.shopMore); if(i) openShopItemSheet(i); });
  document.querySelectorAll('[data-shop-row]').forEach(el=>longPress(el,()=>{
    const i=state.shopping.items.find(x=>x.id===el.dataset.shopRow); if(i) openShopItemSheet(i);
  }));
  document.querySelectorAll('[data-shop-hist]').forEach(b=>b.onclick=()=>openItemHistoryModal(b.dataset.shopHist));
  document.querySelectorAll('[data-shop-tick]').forEach(b=>b.onclick=()=>{
    const item=state.shopping.items.find(x=>x.id===b.dataset.shopTick); if(!item)return;
    if(!item.bought && state.shopping.mode==='cart'){ item.inCart=!item.inCart; saveState(); render(); return; }
    if(item.bought){
      openConfirm('Untick bought item?','Expense may double-count if you check out again.', 'Untick', ()=>{
        const shared=item.entryId&&state.shopping.items.some(x=>x.id!==item.id&&x.entryId===item.entryId);
        if(item.entryId&&!shared) state.cycles.forEach(c=>{ const i=c.entries.findIndex(e=>e.id===item.entryId); if(i>=0)c.entries.splice(i,1); });
        if(shared&&item.actualPrice) state.cycles.forEach(c=>{ const e=c.entries.find(x=>x.id===item.entryId); if(e)e.amount=Math.max(0,e.amount-item.actualPrice); });
        item.bought=false; item.actualPrice=0; item.entryId=null; saveState(); render(); toast(shared?'Unticked (combined bill kept)':'Unticked, expense removed');
      });
      return;
    }
    const cycle=activeCycle(); const cat=catalogItem(item.name); const dr=shopDisplayRate(cat,item);
    openModal(`<h2>${esc(item.name)} · ${item.qty} ${esc(item.unit)}</h2>
      <p class="muted">${dr?`Last Rs ${fmtRs(dr.rate)}/${esc(dr.unit)} on ${esc(fmtBs(cat.lastPaidDate,state.settings.lang))}`:'First time — rate will be remembered.'}</p>
      <div class="amount-hero"><select id="shopPaidCur" aria-label="Currency" style="width:auto"><option value="NPR" ${(item.cur||shopCurrency())!=='INR'?'selected':''}>NPR</option><option value="INR" ${(item.cur||shopCurrency())==='INR'?'selected':''}>INR</option></select><input autocomplete="off" id="shopPaid" type="number" inputmode="numeric" min="1" value="${(item.cur==='INR'?item.estOriginal:item.estPrice)||''}" placeholder="Paid amount"></div>
      <p class="muted" id="shopPaidCurConv"></p>
      <input autocomplete="off" id="shopVendor" type="text" placeholder="Shop / kirana name (optional)" value="${esc(item.shop||'')}" style="margin-bottom:8px">
      <div class="form-grid"><select id="shopCat"><option value="">Daily expense</option>${cycle?cycle.fixed.map(f=>`<option value="${f.id}" ${f.id===((state.shopping.defaultCategoryId&&cycle.fixed.some(x=>x.id===state.shopping.defaultCategoryId))?state.shopping.defaultCategoryId:guessShopExpenseCatId(cycle,item.name,guessAisle(item.name,item.aisle)))?'selected':''}>${esc(f.name)}</option>`).join(''):''}</select>
      <select id="shopAcc">${state.accounts.filter(a=>!a.archived).map(a=>`<option value="${a.id}" ${a.id==='cash'?'selected':''}>${esc(a.name)}</option>`).join('')}</select></div>
      ${isFamily()?`<select id="shopMember" style="margin-top:10px"><option value="">For whom? No tag</option>${MEMBERS.map(m=>`<option ${m==='Home'?'selected':''}>${m}</option>`).join('')}</select>`:''}
      <div class="row" style="margin-top:14px"><button class="btn secondary" type="button" id="shopCancel">Cancel</button><button class="btn" type="button" id="shopBuy">Bought ✓</button></div>`);
    $('#shopCancel').onclick=closeModal; bindConversion('shopPaid','shopPaidCur'); $('#shopPaid').focus({preventScroll:true}); $('#shopPaid').select();
    $('#shopBuy').onclick=()=>{ const paidRaw=parseInt($('#shopPaid').value,10); if(!paidRaw||paidRaw<=0)return;
      const pcur=$('#shopPaidCur').value, paid=toNpr(paidRaw,pcur), shop=$('#shopVendor').value.trim();
      item.bought=true; item.actualPrice=paid; item.cur=pcur; item.actualOriginal=pcur==='INR'?paidRaw:0; if(shop) item.shop=shop;
      const entry={id:uid(),createdAt:Date.now(),kind:'daily',label:item.name,amount:paid,currency:pcur,originalAmount:paidRaw,date:todayIso(),categoryId:$('#shopCat').value||null,accountId:$('#shopAcc').value||null,member:($('#shopMember')||{}).value||null,note:shop?`Shop: ${shop}`:null};
      if(cycle){ cycle.entries.push(entry); item.entryId=entry.id;
        const cat=cycle.fixed.find(f=>f.id===entry.categoryId);
        rectifySameItemEntries(state,entry.label,cat?cat.name:null,entry.member||null); }
      recordCatalogPurchase(item.name,item.qty,item.unit,paid,shop);
      archiveBoughtShoppingList([item]); saveState(); closeModal(); render(); toast(pcur==='INR'?`Logged ₹${fmtRs(paidRaw)} = Rs ${fmtRs(paid)}`:`Logged Rs ${fmtRs(paid)}`); };
  });
  const cl=$('#shopClear'); if(cl) cl.onclick=()=>{
    const prevBought=state.shopping.items.filter(i=>i.bought);
    if(!prevBought.length) return;
    openConfirm('Clear bought items?',`Remove ${prevBought.length} bought item${prevBought.length===1?'':'s'} from this list? They remain saved in Previous lists and Rates.`,'Clear',()=>{
      archiveBoughtShoppingList();
      const snapshot=state.shopping.items.slice();
      state.shopping.items=state.shopping.items.filter(i=>!i.bought);
      saveState(); render();
      toast(`Cleared ${prevBought.length} item(s)`,t().undo,()=>{ state.shopping.items=snapshot; saveState(); render(); });
    });
  };
  const ru=$('#shopReuse'); if(ru) ru.onclick=()=>{ archiveBoughtShoppingList(); state.shopping.items.forEach(i=>{ if(i.bought){ i.bought=false;i.inCart=false;i.actualPrice=0;i.entryId=null; const cat=catalogItem(i.name); i.estPrice=cat&&cat.lastPricePerUnit&&cat.unit===i.unit?Math.round(cat.lastPricePerUnit*i.qty):i.estPrice; } }); saveState(); render(); };
  const bk=$('#shopBasket'); if(bk) bk.onclick=()=>{
    const allOpen=state.shopping.items.filter(i=>!i.bought);
    const open=allOpen.some(i=>i.inCart)?allOpen.filter(i=>i.inCart):allOpen;
    const est=open.reduce((a,i)=>a+(i.estPrice||0),0);
    const cycle=activeCycle();
    const defCatId=(state.shopping.defaultCategoryId&&cycle&&cycle.fixed.some(x=>x.id===state.shopping.defaultCategoryId))?state.shopping.defaultCategoryId:guessShopExpenseCatId(cycle,open.length===1?open[0].name:'',open.length===1?guessAisle(open[0].name,open[0].aisle):'');
    openModal(`<h2>Basket checkout</h2>
      <p class="muted">${open.length} item${open.length===1?'':'s'}: ${open.map(i=>esc(i.name)).join(', ')}</p>
      <div class="amount-hero"><select id="bkCur" aria-label="Currency" style="width:auto"><option value="NPR" ${shopCurrency()!=='INR'?'selected':''}>NPR</option><option value="INR" ${shopCurrency()==='INR'?'selected':''}>INR</option></select><input autocomplete="off" id="bkTotal" type="number" inputmode="numeric" min="1" value="${shopCurrency()==='INR'&&est?Math.round(est/INR_TO_NPR):(est||'')}" placeholder="Bill total"></div>
      <p class="muted" id="bkCurConv"></p>
      <input autocomplete="off" id="bkVendor" type="text" placeholder="Shop / mart name (optional)" style="margin-bottom:8px">
      <div class="form-grid">
        <select id="bkCat"><option value="">Daily expense</option><option value="__new">+ New category…</option>${(cycle?cycle.fixed:[]).map(f=>`<option value="${f.id}" ${f.id===defCatId?'selected':''}>${esc(f.name)}</option>`).join('')}</select>
        <select id="bkAcc">${state.accounts.filter(a=>!a.archived).map(a=>`<option value="${a.id}" ${a.id==='cash'?'selected':''}>${esc(a.name)}</option>`).join('')}</select>
      </div>
      <div id="bkNewCat" hidden style="margin-top:8px"><div class="form-grid"><input autocomplete="off" id="bkNewCatName" type="text" placeholder="New category name"><input autocomplete="off" id="bkNewCatBudget" type="number" inputmode="numeric" min="0" placeholder="Monthly budget (optional)"></div></div>
      ${open.length>1?`<button type="button" class="note-toggle" id="bkSplitToggle" style="margin-top:8px">▸ Enter individual item prices</button>
      <div id="bkSplitBox" hidden style="margin-top:6px">${open.map((it,idx)=>`<div class="kv" style="padding:6px 0"><span>${esc(it.name)} <small class="muted">${it.qty} ${esc(it.unit)}</small></span><input autocomplete="off" type="number" inputmode="numeric" min="0" data-bk-item="${idx}" value="${it.estPrice||''}" placeholder="Rs" style="width:92px;padding:7px 10px;font-size:15px"></div>`).join('')}</div>`:''}
      <div class="row" style="margin-top:14px"><button class="btn secondary" type="button" id="bkCancel">Cancel</button><button class="btn" type="button" id="bkBuy">Log bill ✓</button></div>`);
    $('#bkCancel').onclick=closeModal; bindConversion('bkTotal','bkCur'); $('#bkCat').onchange=()=>{ const nc=$('#bkNewCat'); nc.hidden=$('#bkCat').value!=='__new'; if(!nc.hidden) $('#bkNewCatName').focus(); };
    const stg=$('#bkSplitToggle');
    if(stg) stg.onclick=()=>{
      const box=$('#bkSplitBox'); box.hidden=!box.hidden;
      stg.textContent=(box.hidden?'▸':'▾')+' Enter individual item prices';
    };
    document.querySelectorAll('[data-bk-item]').forEach(inp=>inp.oninput=()=>{
      const sum=[...document.querySelectorAll('[data-bk-item]')].reduce((a,x)=>a+(Math.max(0,parseInt(x.value,10)||0)),0);
      if(sum>0){ const cur=$('#bkCur').value; $('#bkTotal').value=cur==='INR'?Math.round(sum/INR_TO_NPR):sum; if($('#bkTotal').oninput) $('#bkTotal').oninput(); }
    });
    $('#bkBuy').onclick=()=>{ const totalRaw=parseInt($('#bkTotal').value,10); if(!totalRaw||totalRaw<=0)return;
      const bcur=$('#bkCur').value, total=toNpr(totalRaw,bcur), shop=$('#bkVendor').value.trim();
      const entry={id:uid(),createdAt:Date.now(),kind:'daily',label:(shop?shop+' bill':'Kirana bill')+' ('+open.slice(0,3).map(i=>i.name).join(', ')+(open.length>3?' +'+(open.length-3)+' more':'')+')',amount:total,currency:bcur,originalAmount:totalRaw,date:todayIso(),categoryId:(()=>{ const v=$('#bkCat').value; if(v==='__new'){ const name=$('#bkNewCatName').value.trim(); if(!name||!cycle) return null; let cat=cycle.fixed.find(f=>f.name.toLowerCase()===name.toLowerCase()); if(!cat){ cat={id:uid(),name,amount:parseInt($('#bkNewCatBudget').value,10)||0,recurring:false}; cycle.fixed.push(cat); } return cat.id; } return v||null; })(),accountId:$('#bkAcc').value||null,note:shop?`Shop: ${shop}`:null};
      if(cycle) cycle.entries.push(entry);
      const splitInputs=[...document.querySelectorAll('[data-bk-item]')];
      const splitVisible=$('#bkSplitBox')&&!$('#bkSplitBox').hidden&&splitInputs.length===open.length;
      const estTotal=open.reduce((a,i)=>a+(i.estPrice||0),0);
      const unestCount=open.filter(x=>!x.estPrice).length;
      const allEst=open.every(x=>x.estPrice>0);
      open.forEach((i,idx)=>{
        i.bought=true; i.inCart=false; i.entryId=entry.id; if(shop) i.shop=shop;
        const explicit=splitVisible?(parseInt(splitInputs[idx].value,10)||0):0;
        if(explicit>0) i.actualPrice=explicit;
        else i.actualPrice=(estTotal>0&&(allEst||estTotal>total))?(i.estPrice?Math.round(i.estPrice/estTotal*total):0):(estTotal>0&&i.estPrice?i.estPrice:Math.round(Math.max(0,total-estTotal)/Math.max(1,unestCount)));
        if(i.actualPrice>0) recordCatalogPurchase(i.name,i.qty,i.unit,i.actualPrice,shop);
      });
      entry.billItems=open.map(i=>({id:i.id,name:i.name,qty:i.qty,unit:i.unit,amount:i.actualPrice||0}));
      archiveBoughtShoppingList(open); saveState(); closeModal(); render();
      toast(bcur==='INR'?'Bill logged ₹'+fmtRs(totalRaw)+' = Rs '+fmtRs(total):'Bill logged Rs '+fmtRs(total)); };
  };
}

function renderList(){ $('#app').innerHTML=shoppingPanel();
  let scr=document.getElementById('shopCheckoutRoot');
  if(!scr){ scr=document.createElement('div'); scr.id='shopCheckoutRoot'; document.body.appendChild(scr); }
  const open=state.shopping.items.filter(i=>!i.bought);
  const inCart=open.filter(i=>i.inCart);
  const tx=shopTxt();
  const sum=shoppingEstimateSummary(inCart);
  scr.innerHTML=(shoppingTab==='current'&&inCart.length)?`<div class="shop-checkout"><span><b>${inCart.length} item${inCart.length===1?'':'s'} · ${fmtEstBadge(sum,shopCurrency())}</b></span><button class="btn" type="button" id="shopBasket">${esc(tx.checkout)}</button></div>`:'';
  bindShopping(); }

const KHETI_CATS=['Tools','Fertilizer','Combine cutting','Seed','Labour','Tractor','Irrigation','Pesticide','Crop sale','Other'];
const KHETI_CROPS=['Paddy','Wheat','Maize','Mustard','Vegetables','General'];
function khetiRows(){
  const fromExp=(state.cycles||[]).flatMap(c=>(c.entries||[]).filter(e=>{const cat=(c.fixed||[]).find(f=>f.id===e.categoryId);return cat&&/agriculture|kheti/i.test(cat.name);}).map(e=>({id:'exp:'+e.id,label:e.label||'Agriculture',kind:e.kind==='extra_in'?'sale':'expense',category:'From expenses',crop:/wheat|gehu/i.test(e.label||'')?'Wheat':/paddy|dhan/i.test(e.label||'')?'Paddy':/maize|makai|corn/i.test(e.label||'')?'Maize':/mustard|tori|sarso/i.test(e.label||'')?'Mustard':/veg|tarkari|aloo|pyaj|tomato/i.test(e.label||'')?'Vegetables':'General',amount:e.amount,currency:e.currency,originalAmount:e.originalAmount,accountId:e.accountId,date:e.date,fromExpense:true})));
  const list=[...(state.agriculture||[]),...fromExp].sort((a,b)=>String(b.date).localeCompare(String(a.date)));
  if(!list.length) return `<div class="empty">No agriculture entries yet — tools, fertilizer, combine cutting, seed…</div>`;
  const exp=list.filter(a=>a.kind!=='sale').reduce((x,a)=>x+a.amount,0);
  const inc=list.filter(a=>a.kind==='sale').reduce((x,a)=>x+a.amount,0);
  const byCrop={}; list.forEach(a=>{const c=a.crop||'General'; byCrop[c]=byCrop[c]||{exp:0,inc:0}; if(a.kind==='sale')byCrop[c].inc+=a.amount; else byCrop[c].exp+=a.amount;});
  return `<div class="event-stats"><div><small>Expense</small><b>${fmtMoney(exp)}</b></div><div><small>Crop sale</small><b>${fmtMoney(inc)}</b></div><div style="grid-column:1/-1"><small>Net</small><b class="${inc-exp<0?'neg':''}">${fmtMoney(inc-exp)}</b></div></div>`
   +Object.entries(byCrop).map(([c,v])=>`<div class="kv"><span>${esc(c)}</span><span class="muted">spent ${fmtMoney(v.exp)}${v.inc?` · sold ${fmtMoney(v.inc)}`:''}</span></div>`).join('')
   +list.map(a=>{const acc=state.accounts.find(x=>x.id===a.accountId);return `<div class="cat-row"><div class="cat-head"><strong>${esc(a.label)}</strong><span class="${a.kind==='sale'?'':'neg'}">${a.kind==='sale'?'+':'−'}${fmtMoney(a.amount)}${a.currency==='INR'?` <span class="muted">(₹${fmtRs(a.originalAmount)})</span>`:''}</span></div><div class="cat-sub"><span>${esc(a.category||'Other')} · ${esc(a.crop||'General')} · ${esc(fmtBs(a.date,state.settings.lang))}${acc?` · ${esc(acc.name)}`:''}</span>${a.fromExpense?'':`<span class="cat-actions"><button type="button" data-edit-kheti="${a.id}" aria-label="Edit">✎</button><button type="button" data-del-kheti="${a.id}" aria-label="Delete">✕</button></span>`}</div></div>`;}).join('');
}
function openKhetiModal(existing){
  const s=t(), today=todayIso();
  openModal(`<h2>🌾 ${existing?'Edit':'Add'} agriculture entry</h2><form id="kForm">
    <div class="amount-hero"><select id="kCurrency" aria-label="Currency"><option value="NPR" ${!existing||existing.currency!=='INR'?'selected':''}>NPR</option><option value="INR" ${existing&&existing.currency==='INR'?'selected':''}>INR</option></select><input autocomplete="off" id="kAmount" type="number" inputmode="numeric" min="1" required value="${existing?existing.originalAmount:''}" placeholder="0"></div>
    <label for="kLabel">What for?</label><input autocomplete="off" id="kLabel" required placeholder="e.g. Urea fertilizer, combine cutting" value="${existing?esc(existing.label):''}">
    <div class="form-grid"><div><label for="kKind">Type</label><select id="kKind"><option value="expense" ${!existing||existing.kind!=='sale'?'selected':''}>Expense</option><option value="sale" ${existing&&existing.kind==='sale'?'selected':''}>Crop sale (income)</option></select></div>
    <div><label for="kCat">Category</label><select id="kCat">${KHETI_CATS.map(c=>`<option ${existing&&existing.category===c?'selected':''}>${c}</option>`).join('')}</select></div></div>
    <div class="form-grid"><div><label for="kCrop">Crop</label><select id="kCrop">${KHETI_CROPS.map(c=>`<option ${existing&&existing.crop===c?'selected':''}>${c}</option>`).join('')}</select></div>
    <div><label for="kAccount">${esc(s.account)}</label><select id="kAccount"><option value="">${esc(s.noAccount)}</option>${accountOptions(existing?existing.accountId:'cash')}</select></div></div>
    <label for="kDate">${esc(s.date)}</label><input autocomplete="off" id="kDate" type="date" required value="${existing?existing.date:today}">
    <div class="row" style="margin-top:14px"><button class="btn secondary" type="button" id="kCancel">${esc(s.cancel)}</button><button class="btn" type="submit">${esc(s.save)}</button></div></form>`);
  $('#kCancel').onclick=closeModal;
  setTimeout(()=>{const a=$('#kAmount'); if(a)a.focus({preventScroll:true});},50);
  $('#kForm').onsubmit=e=>{e.preventDefault();
    const originalAmount=parseInt($('#kAmount').value,10), label=$('#kLabel').value.trim();
    if(!originalAmount||originalAmount<=0||!label) return;
    const currency=$('#kCurrency').value;
    const data={label,kind:$('#kKind').value,category:$('#kCat').value,crop:$('#kCrop').value,amount:toNpr(originalAmount,currency),currency,originalAmount,accountId:$('#kAccount').value||null,date:$('#kDate').value||today};
    state.agriculture=state.agriculture||[];
    if(existing) Object.assign(existing,data); else state.agriculture.push({id:uid(),...data});
    saveState(); closeModal(); render(); toast(s.saved);};
}

function renderMoney(){
  const s=t(), bal=accountBalances(state);
  const total=state.accounts.filter(a=>!a.archived).reduce((sum,a)=>sum+(bal[a.id]||0),0);
  $('#app').innerHTML=`<h1>${esc(s.money)}</h1>${segHtml('money',[['accounts','Accounts'],['bills','Bills'],['events','Events'],['udharo','Udharo'],['kheti','Kheti']],'accounts')}
    <section class="card" data-panel="money:accounts"><h2>${esc(s.accounts)}</h2>
      ${state.accounts.map(a=>`<div class="kv"><span>${esc(a.name)}${a.archived?` <span class="muted">(${esc(s.archived)})</span>`:''}</span>
        <span><b>${fmtMoney(bal[a.id]||0)}</b>
        <button type="button" data-edit-account="${a.id}" aria-label="${esc(s.edit)}" style="background:none;border:0;color:var(--muted)">✎</button></span></div>`).join('')}
      <div class="kv"><span><b>${esc(s.totalBalance)}</b></span><b>${fmtMoney(total)}</b></div>
      <div class="row" style="margin-top:12px"><button class="btn secondary" id="addAccountBtn" type="button">+ ${esc(s.addAccount)}</button><button class="btn secondary" id="reconcileBtn" type="button">Reconcile</button>
      <button class="btn" id="addTransferBtn" type="button">⇄ Withdraw / Transfer</button></div>
    </section>
    <section class="card" data-panel="money:accounts"><h2>${esc(s.transfer)}</h2>
      ${state.transfers.length?state.transfers.slice().reverse().map(tr=>{
        const from=state.accounts.find(a=>a.id===tr.fromAccountId), to=state.accounts.find(a=>a.id===tr.toAccountId);
        return `<div class="entry"><div>${esc(from?from.name:'?')} → ${esc(to?to.name:'?')}${tr.label?` <span class="muted">· ${esc(tr.label)}</span>`:''}<div class="muted">${esc(fmtBs(tr.date,state.settings.lang))}${tr.fee?` · fee Rs ${fmtRs(tr.fee)}`:''}</div></div>
          <div class="amt">${fmtMoney(tr.amount)}${tr.fee?`<div class="muted" style="font-size:12px">+Rs ${fmtRs(tr.fee)} fee</div>`:''}</div>
          <button type="button" data-del-transfer="${tr.id}" aria-label="${esc(s.delete)}">✕</button></div>`;}).join('')
        :`<div class="empty">—</div>`}
    </section>
    <section class="card" data-panel="money:bills"><h2>Subscriptions & bills due</h2>
      ${state.subscriptions.length?`<p class="muted">About Rs ${fmtRs(state.subscriptions.reduce((a,x)=>a+subscriptionStatus(x).monthly,0))} / month</p>`+state.subscriptions.slice().sort((a,b)=>a.nextDue.localeCompare(b.nextDue)).map(sub=>{const st=subscriptionStatus(sub);const acc=state.accounts.find(a=>a.id===sub.accountId);return `<div class="cat-row"><div class="cat-head"><strong>${esc(sub.name)}</strong><span class="${st.overdue?'neg':''}">Rs ${fmtRs(sub.amount)}</span></div><div class="cat-sub"><span>${st.overdue?`Overdue by ${Math.abs(st.days)} day(s)`:st.days===0?'Due today':`Due in ${st.days} day(s)`} · ${esc(fmtBs(sub.nextDue,state.settings.lang))}${sub.everyMonths>1?` · every ${sub.everyMonths} months`:''}${acc?` · ${esc(acc.name)}`:''}${sub.lastPaid?` · Paid ${esc(fmtBs(sub.lastPaid,state.settings.lang))}`:''}</span><span class="cat-actions"><button type="button" class="btn small" data-pay-sub="${sub.id}" ${sub.lastPaid===todayIso()?'disabled':''}>${sub.lastPaid===todayIso()?'Paid today':'Mark paid'}</button><button type="button" data-edit-sub="${sub.id}" aria-label="${esc(s.edit)}">✎</button><button type="button" data-del-sub="${sub.id}" aria-label="${esc(s.delete)}">✕</button></span></div></div>`;}).join(''):`<div class="empty">No subscriptions yet — add internet, gym, recharge, Netflix…</div>`}
      <button class="btn secondary block" id="addSubBtn" type="button" style="margin-top:12px">+ Add subscription / bill</button>
    </section>
    <section class="card" data-panel="money:events"><h2>${esc(s.events)}</h2>${eventRows(true)}
      <button class="btn secondary block" id="addEventBtn" type="button" style="margin-top:12px">+ ${esc(s.addEvent)}</button>
    </section>
    <section class="card" data-panel="money:udharo"><h2>${esc(s.udharo)}</h2>
      ${(()=>{const nets=udharoNetByPerson(state.udharo); return nets.length?`<div style="margin-bottom:12px;padding:10px 12px;border-radius:14px;background:var(--surface2)"><div class="muted" style="font-size:12px;font-weight:700;margin-bottom:6px">NET BY PERSON</div>${nets.map(n=>`<div class="kv" style="padding:5px 0;font-size:13.5px"><span><b>${esc(n.person)}</b> · <span class="muted">${n.net>0?'owes you':n.net<0?'you owe':'settled'}</span></span><span class="cat-actions"><b class="${n.net<0?'neg':''}">Rs ${fmtRs(Math.abs(n.net))}</b><button type="button" class="btn secondary small" data-share-udharo="${esc(n.person)}" style="padding:4px 10px;font-size:12px">Share</button></span></div>`).join('')}</div>`:'';})()}
      ${state.udharo.length?state.udharo.map(u=>{ const out=udharoOutstanding(u); const reps=u.repayments||[];
        return `<div class="cat-row"><div class="cat-head"><strong>${esc(u.person)}</strong>
          <span class="${out>0?'':'muted'}">${u.direction==='lent'?esc(s.lent):esc(s.borrowed)} · ${esc(s.remaining)} Rs ${fmtRs(Math.max(0,out))}</span></div>
          <div class="cat-sub"><span>${esc(s.amount)} Rs ${fmtRs(u.amount)}${u.dueDate?` · ${esc(s.dueDate)} ${esc(fmtBs(u.dueDate,state.settings.lang))}`:''}</span>
          <span class="cat-actions">${out>0?`<button type="button" class="btn small" data-repay="${u.id}">${esc(s.repay)}</button>`:''}
          <button type="button" data-del-udharo="${u.id}" aria-label="${esc(s.delete)}">✕</button></span></div>
          ${reps.length?`<div style="margin-top:6px;padding-left:10px;border-left:2px solid var(--border)">${reps.map(r=>{const ra=state.accounts.find(a=>a.id===(r.accountId||u.accountId));return `<div class="kv" style="padding:5px 0;font-size:13px"><span class="muted">${esc(fmtBs(r.date,state.settings.lang))}${ra?` · ${esc(ra.name)}`:''}</span><span class="cat-actions"><b>Rs ${fmtRs(r.amount)}</b><button type="button" data-edit-repay="${u.id}:${r.id}" aria-label="${esc(s.edit)}">✎</button><button type="button" data-del-repay="${u.id}:${r.id}" aria-label="${esc(s.delete)}">✕</button></span></div>`;}).join('')}</div>`:''}</div>`;}).join('')
        :`<div class="empty">—</div>`}
      <button class="btn secondary block" id="addUdharoBtn" type="button" style="margin-top:12px">+ ${esc(s.addUdharo)}</button>
    </section>
    <section class="card" data-panel="money:kheti"><h2>🌾 Agriculture hisab</h2>${khetiRows()}
      <button class="btn block" id="addKhetiBtn" type="button" style="margin-top:12px">+ Add agriculture entry</button>
    </section>`;
  $('#addKhetiBtn').onclick=()=>openKhetiModal(null);
  document.querySelectorAll('[data-edit-kheti]').forEach(b=>b.onclick=()=>{const a=(state.agriculture||[]).find(x=>x.id===b.dataset.editKheti); if(a) openKhetiModal(a);});
  document.querySelectorAll('[data-del-kheti]').forEach(b=>b.onclick=()=>{const i=(state.agriculture||[]).findIndex(x=>x.id===b.dataset.delKheti); if(i<0)return; const [r]=state.agriculture.splice(i,1); saveState(); render(); toast(t().deleted,t().undo,()=>{state.agriculture.splice(i,0,r);saveState();render();});});
  $('#addAccountBtn').onclick=()=>openAccountModal(null);
  const rb=$('#reconcileBtn'); if(rb) rb.onclick=()=>{ const bal=accountBalances(); const active=state.accounts.filter(a=>!a.archived); const defAcc=active.find(a=>a.id==='cash')||active[0]; if(!defAcc)return;
    openModal(`<h2>Reconcile balance</h2>
      <label for="rcAccount">${esc(s.account)}</label><select id="rcAccount">${accountOptions(defAcc.id)}</select>
      <p class="muted" id="rcHint"></p>
      <div class="amount-hero"><span class="amount-cur">Rs</span><input autocomplete="off" id="rcAmount" type="number" inputmode="numeric" placeholder="Actual balance"></div>
      <div class="row" style="margin-top:14px"><button class="btn secondary" type="button" id="rcCancel">${esc(s.cancel)}</button><button class="btn" type="button" id="rcSave">Fix balance</button></div>`);
    const updHint=()=>{ const a=state.accounts.find(x=>x.id===$('#rcAccount').value)||defAcc; const v=bal[a.id]||0; $('#rcHint').textContent=`App says ${a.name} has Rs ${v<0?'−':''}${fmtRs(v)}. Enter the actual balance to adjust.`; };
    $('#rcAccount').onchange=updHint; updHint();
    $('#rcCancel').onclick=closeModal;
    $('#rcSave').onclick=()=>{ const acc=state.accounts.find(x=>x.id===$('#rcAccount').value)||defAcc; const actual=parseInt($('#rcAmount').value,10); if(isNaN(actual))return; const diff=actual-(bal[acc.id]||0);
      if(diff!==0){ const cycle=activeCycle(); if(cycle) cycle.entries.push({id:uid(),createdAt:Date.now(),kind:diff>0?'extra_in':'daily',label:diff>0?`${acc.name} found (reconcile)`:`${acc.name} adjustment (reconcile)`,amount:Math.abs(diff),currency:'NPR',originalAmount:Math.abs(diff),date:todayIso(),categoryId:null,accountId:acc.id}); }
      saveState(); closeModal(); render(); toast(diff===0?'Balance already correct':'Balance fixed by Rs '+fmtRs(Math.abs(diff))); };
  };
  $('#addTransferBtn').onclick=()=>openTransferModal();
  $('#addUdharoBtn').onclick=()=>openUdharoModal();
  $('#addEventBtn').onclick=()=>openEventModal();
  $('#addSubBtn').onclick=()=>openSubscriptionModal(null);
  document.querySelectorAll('[data-edit-sub]').forEach(b=>b.onclick=()=>{const sub=state.subscriptions.find(x=>x.id===b.dataset.editSub); if(sub) openSubscriptionModal(sub);});
  document.querySelectorAll('[data-del-sub]').forEach(b=>b.onclick=()=>{const i=state.subscriptions.findIndex(x=>x.id===b.dataset.delSub); if(i<0)return; const [r]=state.subscriptions.splice(i,1); saveState(); render(); toast(s.deleted,s.undo,()=>{state.subscriptions.splice(i,0,r);saveState();render();});});
  document.querySelectorAll('[data-pay-sub]').forEach(b=>b.onclick=()=>{
    const sub=state.subscriptions.find(x=>x.id===b.dataset.paySub); const cycle=activeCycle(); if(!sub||!cycle)return;
    if(sub.lastPaid===todayIso()){ toast('Already marked paid today'); return; }
    const doPay=()=>{
      const prev={...sub};
      const entry={id:uid(),createdAt:Date.now(),kind:'daily',label:sub.name,amount:sub.amount,currency:'NPR',originalAmount:sub.amount,date:todayIso(),categoryId:sub.categoryId||null,accountId:sub.accountId||null};
      cycle.entries.push(entry);
      const cat=cycle.fixed.find(f=>f.id===entry.categoryId);
      rectifySameItemEntries(state,entry.label,cat?cat.name:null,null);
      Object.assign(sub,advanceSubscription(sub)); saveState(); render();
      toast('Marked paid',s.undo,()=>{
        const i=cycle.entries.findIndex(e=>e.id===entry.id); if(i>=0)cycle.entries.splice(i,1);
        Object.assign(sub,prev); saveState(); render();
      });
    };
    const st=subscriptionStatus(sub);
    if(st.days>7){
      openModal(`<h2>Mark paid early?</h2><p class="muted">${esc(sub.name)} Rs ${fmtRs(sub.amount)} is due in ${st.days} day(s). Marking paid adds Rs ${fmtRs(sub.amount)} expense today.</p>
      <div class="row"><button class="btn secondary" type="button" id="payCancel">Cancel</button><button class="btn" type="button" id="payConfirm">Mark paid</button></div>`);
      $('#payCancel').onclick=closeModal;
      $('#payConfirm').onclick=()=>{closeModal();doPay();};
    } else doPay();
  });
  bindEventButtons();
  document.querySelectorAll('[data-edit-account]').forEach(b=>b.onclick=()=>{
    const a=state.accounts.find(x=>x.id===b.dataset.editAccount); if(a) openAccountModal(a); });
  document.querySelectorAll('[data-del-transfer]').forEach(b=>b.onclick=()=>{
    const i=state.transfers.findIndex(x=>x.id===b.dataset.delTransfer); if(i<0) return;
    const [r]=state.transfers.splice(i,1); saveState(); render();
    toast(s.deleted,s.undo,()=>{ state.transfers.splice(i,0,r); saveState(); render(); }); });
  document.querySelectorAll('[data-repay]').forEach(b=>b.onclick=()=>{
    const u=state.udharo.find(x=>x.id===b.dataset.repay); if(u) openRepayModal(u); });
  document.querySelectorAll('[data-edit-repay]').forEach(b=>b.onclick=()=>{
    const [uId,rId]=b.dataset.editRepay.split(':');
    const u=state.udharo.find(x=>x.id===uId); const r=u&&(u.repayments||[]).find(x=>x.id===rId);
    if(u&&r) openRepayModal(u,r); });
  document.querySelectorAll('[data-del-repay]').forEach(b=>b.onclick=()=>{
    const [uId,rId]=b.dataset.delRepay.split(':');
    const u=state.udharo.find(x=>x.id===uId); if(!u||!Array.isArray(u.repayments)) return;
    const i=u.repayments.findIndex(x=>x.id===rId); if(i<0) return;
    const [r]=u.repayments.splice(i,1); saveState(); render();
    toast(s.deleted,s.undo,()=>{ u.repayments.splice(i,0,r); saveState(); render(); }); });
  document.querySelectorAll('[data-share-udharo]').forEach(b=>b.onclick=async ()=>{
    const name=b.dataset.shareUdharo, key=normalizeItemLabel(name);
    const items=state.udharo.filter(u=>normalizeItemLabel(u.person)===key&&udharoOutstanding(u)>0);
    const lent=items.filter(u=>u.direction==='lent').reduce((a,u)=>a+udharoOutstanding(u),0);
    const bor=items.filter(u=>u.direction!=='lent').reduce((a,u)=>a+udharoOutstanding(u),0);
    const net=lent-bor;
    const ne=state.settings.lang==='ne';
    const lines=items.map(u=>`• ${fmtBs(u.date,state.settings.lang)}: ${u.direction==='lent'?(ne?'दिएको':'Lent'):(ne?'लिएको':'Borrowed')} Rs ${fmtRs(udharoOutstanding(u))}`);
    const txt=(ne?`उधारो हिसाब — ${name}\n`:`Udharo hisab — ${name}\n`)+lines.join('\n')+'\n'+(net>0?(ne?`तपाईंले मलाई दिनुपर्ने बाँकी: Rs ${fmtRs(net)}`:`Net you owe me: Rs ${fmtRs(net)}`):net<0?(ne?`मैले तपाईंलाई दिनुपर्ने बाँकी: Rs ${fmtRs(Math.abs(net))}`:`Net I owe you: Rs ${fmtRs(Math.abs(net))}`):(ne?'हिसाब बराबर':'Settled'));
    try{ if(navigator.share){ await navigator.share({title:'Udharo hisab',text:txt}); return; } }catch(_){}
    copyText(txt);
  });
  document.querySelectorAll('[data-del-udharo]').forEach(b=>b.onclick=()=>{
    const i=state.udharo.findIndex(x=>x.id===b.dataset.delUdharo); if(i<0) return;
    const [r]=state.udharo.splice(i,1); saveState(); render();
    toast(s.deleted,s.undo,()=>{ state.udharo.splice(i,0,r); saveState(); render(); }); });
  bindSeg('money','accounts');
}

function eventRows(editable){
  const s=t();
  if(!state.events.length) return `<div class="empty">—</div>`;
  return state.events.map(ev=>{ const st=eventStats(ev);
    const pct=st.total?Math.min(100,Math.round(st.paid/st.total*100)):0;
    return `<div class="event-card">
      <div class="event-head"><strong>${esc(ev.name)}</strong><span>${esc(fmtBs(ev.date,state.settings.lang))} · ${st.daysLeft} days</span></div>
      <div class="progress"><div style="width:${pct}%"></div></div>
      <div class="event-stats">
        <div><small>Total</small><b>Rs ${fmtRs(st.total)}</b></div>
        <div><small>Paid · ${pct}%</small><b>Rs ${fmtRs(st.paid)}</b></div>
        <div><small>Still to pay</small><b>Rs ${fmtRs(st.remaining)}</b></div>
        <div><small>Save / day</small><b>Rs ${fmtRs(st.savePerDay)}</b></div>
      </div>
      ${st.items.map(it=>`<div style="border-bottom:1px solid var(--border)"><div class="event-item" style="border-bottom:0">
        <div class="event-item-main"><b>${esc(it.name)}</b>
        <small>${it.total>0?`Paid Rs ${fmtRs(it.paid)} of Rs ${fmtRs(it.total)} · Left Rs ${fmtRs(it.remaining)}`:(it.paid>0?`Advance paid Rs ${fmtRs(it.paid)} · final cost not added`:'Cost not added yet')}</small></div>
        ${editable?`<span class="event-actions">${(it.total===0||it.remaining>0)?`<button type="button" class="btn small" data-pay-item="${ev.id}:${it.id}">Pay</button>`:''}
        <button type="button" data-edit-item="${ev.id}:${it.id}" aria-label="${esc(s.edit)}">✎</button>
        <button type="button" data-del-item="${ev.id}:${it.id}" aria-label="${esc(s.delete)}">✕</button></span>`:''}
      </div>${(it.payments||[]).length?`<div style="padding:0 0 8px 10px;margin-left:2px;border-left:2px solid var(--border)">${it.payments.map(p=>{const pa=state.accounts.find(a=>a.id===p.accountId);return `<div class="kv" style="padding:4px 0;font-size:13px"><span class="muted">${esc(fmtBs(p.date,state.settings.lang))}${pa?` · ${esc(pa.name)}`:''}</span><span class="cat-actions"><b>Rs ${fmtRs(p.amount)}</b>${editable?`<button type="button" data-edit-pay="${ev.id}:${it.id}:${p.id}" aria-label="${esc(s.edit)}">✎</button><button type="button" data-del-pay="${ev.id}:${it.id}:${p.id}" aria-label="${esc(s.delete)}">✕</button>`:''}</span></div>`;}).join('')}</div>`:''}</div>`).join('')}
      ${editable?`<div class="row" style="margin-top:12px"><button class="btn secondary" type="button" data-add-item="${ev.id}">+ Add item</button>
      <button class="btn secondary" type="button" data-del-event="${ev.id}">${esc(s.delete)}</button></div>`:''}
    </div>`;}).join('');
}
function bindEventButtons(){
  document.querySelectorAll('[data-add-item]').forEach(b=>b.onclick=()=>{
    const ev=state.events.find(x=>x.id===b.dataset.addItem); if(ev) openEventItemModal(ev); });
  document.querySelectorAll('[data-pay-item]').forEach(b=>b.onclick=()=>{
    const [evId,itId]=b.dataset.payItem.split(':');
    const ev=state.events.find(x=>x.id===evId); const it=ev&&ev.items.find(x=>x.id===itId);
    if(ev&&it) openEventPayModal(ev,it); });
  document.querySelectorAll('[data-edit-pay]').forEach(b=>b.onclick=()=>{
    const [evId,itId,pId]=b.dataset.editPay.split(':');
    const ev=state.events.find(x=>x.id===evId); const it=ev&&ev.items.find(x=>x.id===itId);
    const p=it&&(it.payments||[]).find(x=>x.id===pId);
    if(ev&&it&&p) openEventPayModal(ev,it,p); });
  document.querySelectorAll('[data-del-pay]').forEach(b=>b.onclick=()=>{
    const [evId,itId,pId]=b.dataset.delPay.split(':');
    const ev=state.events.find(x=>x.id===evId); const it=ev&&ev.items.find(x=>x.id===itId);
    if(!it||!Array.isArray(it.payments)) return;
    const i=it.payments.findIndex(x=>x.id===pId); if(i<0) return;
    const [r]=it.payments.splice(i,1); saveState(); render();
    toast(t().deleted,t().undo,()=>{ it.payments.splice(i,0,r); saveState(); render(); }); });
  document.querySelectorAll('[data-edit-item]').forEach(b=>b.onclick=()=>{
    const [evId,itId]=b.dataset.editItem.split(':');
    const ev=state.events.find(x=>x.id===evId); const it=ev&&ev.items.find(x=>x.id===itId);
    if(ev&&it) openEventItemModal(ev,it); });
  document.querySelectorAll('[data-del-item]').forEach(b=>b.onclick=()=>{
    const [evId,itId]=b.dataset.delItem.split(':');
    const ev=state.events.find(x=>x.id===evId); if(!ev) return;
    const i=ev.items.findIndex(x=>x.id===itId); if(i<0) return;
    const [r]=ev.items.splice(i,1); saveState(); render();
    toast(t().deleted,t().undo,()=>{ ev.items.splice(i,0,r); saveState(); render(); }); });
  document.querySelectorAll('[data-del-event]').forEach(b=>b.onclick=()=>{
    const i=state.events.findIndex(x=>x.id===b.dataset.delEvent); if(i<0) return;
    const ev=state.events[i]; const st=eventStats(ev);
    openModal(`<h2>Delete ${esc(ev.name)} event?</h2>
      <p class="muted">This removes the event, all vendors and advance records (paid Rs ${fmtRs(st.paid)} / total Rs ${fmtRs(st.total)}). Account balances will go back up by the advances. Daily expenses are not touched.</p>
      <div class="row" style="margin-top:16px">
        <button class="btn secondary" type="button" id="delEvCancel">${esc(t().cancel)}</button>
        <button class="btn" type="button" id="delEvConfirm">Delete event</button>
      </div>`);
    $('#delEvCancel').onclick=closeModal;
    $('#delEvConfirm').onclick=()=>{
      const [r]=state.events.splice(i,1); saveState(); closeModal(); render();
      toast(t().deleted,t().undo,()=>{ state.events.splice(i,0,r); saveState(); render(); });
    };
  });
}
function openEventModal(){
  const s=t();
  openModal(`<h2>${esc(s.addEvent)}</h2><form id="evForm">
    <label for="evName">${esc(s.eventName)}</label><input autocomplete="off" id="evName" required placeholder="e.g. Marriage">
    <label for="evDate">${esc(s.eventDate)}</label><input autocomplete="off" id="evDate" type="date" required>
    <div class="row" style="margin-top:14px"><button class="btn secondary" type="button" id="evCancel">${esc(s.cancel)}</button>
    <button class="btn" type="submit">${esc(s.save)}</button></div></form>`);
  $('#evCancel').onclick=closeModal;
  $('#evForm').onsubmit=e=>{ e.preventDefault();
    const name=$('#evName').value.trim(), date=$('#evDate').value; if(!name||!date) return;
    const ev={id:uid(),name,date,items:[]}; state.events.push(ev);
    saveState(); closeModal(); render(); openEventItemModal(ev); };
}
function openEventItemModal(ev,existing){
  const s=t(), today=todayIso();
  openModal(`<h2>${esc(s.addItem)} — ${esc(ev.name)}</h2><form id="eiForm">
    <label for="eiName">${esc(s.itemName)}</label><input autocomplete="off" id="eiName" required placeholder="e.g. Band baja" value="${esc(existing?existing.name:'')}">
    <div class="chips">${['Band baja','Tent + DJ','Vehicle / bus','Catering','Videography','Car booking','Bride / bridal','Photography','Makeup','Clothes','Jewellery'].map(n=>`<button type="button" class="chip" data-item-chip="${n}">${n}</button>`).join('')}</div>
    <label for="eiTotal">${esc(s.totalAmount)} (Rs) — leave 0 if not decided yet</label><input autocomplete="off" id="eiTotal" type="number" inputmode="numeric" min="0" value="${existing?existing.total:0}">
    <label for="eiAdvance">${esc(s.advancePaid)} (Rs)</label><input autocomplete="off" id="eiAdvance" type="number" inputmode="numeric" min="0" value="0">
    <label for="eiAccount">${esc(s.account)}</label><select id="eiAccount"><option value="">${esc(s.noAccount)}</option>${accountOptions('cash')}</select>
    <label for="eiDate">${esc(s.date)}</label><input autocomplete="off" id="eiDate" type="date" required value="${today}">
    <div class="row" style="margin-top:14px"><button class="btn secondary" type="button" id="eiCancel">${esc(s.cancel)}</button>
    <button class="btn" type="submit">${esc(s.save)}</button></div></form>`);
  $('#eiCancel').onclick=closeModal;
  document.querySelectorAll('[data-item-chip]').forEach(c=>c.onclick=()=>{ $('#eiName').value=c.dataset.itemChip; });
  $('#eiForm').onsubmit=e=>{ e.preventDefault();
    const name=$('#eiName').value.trim(), total=parseInt($('#eiTotal').value,10)||0;
    const rawAdv=parseInt($('#eiAdvance').value,10)||0;
    const advance=total>0?Math.min(total,rawAdv):rawAdv;
    if(!name||total<0) return;
    if(existing){ existing.name=name; existing.total=total;
      if(advance>0) existing.payments.push({id:uid(),amount:advance,accountId:$('#eiAccount').value||null,date:$('#eiDate').value||today});
    } else ev.items.push({id:uid(),name,total,payments:advance>0?[{id:uid(),amount:advance,
      accountId:$('#eiAccount').value||null,date:$('#eiDate').value||today}]:[]});
    saveState(); closeModal(); render(); toast(s.saved); };
}
function openEventPayModal(ev,it,existing){
  const s=t(), today=todayIso();
  const paidOther=(it.payments||[]).filter(p=>p!==existing).reduce((a,p)=>a+p.amount,0);
  const remaining=it.total>0?Math.max(0,it.total-paidOther):null;
  openModal(`<h2>${esc(existing?s.edit:s.payAdvance)} — ${esc(it.name)}</h2><form id="epForm">
    <p class="muted">${remaining!==null?`${esc(s.stillToPay)} Rs ${fmtRs(remaining)}`:'Final vendor cost not set yet'}</p>
    <label for="epAmount">${esc(s.amount)} (Rs)</label><input autocomplete="off" id="epAmount" type="number" inputmode="numeric" min="1" ${remaining!==null?`max="${remaining}"`:''} required value="${existing?existing.amount:''}">
    <label for="epAccount">${esc(s.account)}</label><select id="epAccount"><option value="">${esc(s.noAccount)}</option>${accountOptions(existing?existing.accountId:'cash')}</select>
    <label for="epDate">${esc(s.date)}</label><input autocomplete="off" id="epDate" type="date" required value="${existing?existing.date:today}">
    <div class="row" style="margin-top:14px"><button class="btn secondary" type="button" id="epCancel">${esc(s.cancel)}</button>
    <button class="btn" type="submit">${esc(s.save)}</button></div></form>`);
  $('#epCancel').onclick=closeModal;
  $('#epForm').onsubmit=e=>{ e.preventDefault();
    const raw=parseInt($('#epAmount').value,10)||0;
    const amount=remaining!==null?Math.min(remaining,raw):raw; if(amount<=0) return;
    it.payments=it.payments||[];
    const data={amount,accountId:$('#epAccount').value||null,date:$('#epDate').value||today};
    if(existing) Object.assign(existing,data);
    else it.payments.push({id:uid(),...data});
    saveState(); closeModal(); render(); toast(s.saved); };
}
function openAccountModal(acc){
  const s=t();
  openModal(`<h2>${esc(acc?s.edit:s.addAccount)}</h2><form id="accForm">
    <label for="aName">${esc(s.name)}</label><input autocomplete="off" id="aName" required value="${esc(acc?acc.name:'')}" placeholder="e.g. IME Pay">
    <label for="aOpening">${esc(s.openingBalance)} (Rs)</label>
    <input autocomplete="off" id="aOpening" type="number" inputmode="numeric" value="${acc?acc.openingBalance:0}">
    ${acc?`<div class="switch-row"><span>${esc(s.archive)}</span><input autocomplete="off" type="checkbox" id="aArchived" ${acc.archived?'checked':''}></div>`:''}
    <div class="row" style="margin-top:16px"><button class="btn secondary" type="button" id="aCancel">${esc(s.cancel)}</button>
    <button class="btn" type="submit">${esc(s.save)}</button></div></form>`);
  $('#aCancel').onclick=closeModal;
  $('#accForm').onsubmit=e=>{ e.preventDefault();
    const name=$('#aName').value.trim(); if(!name) return;
    const openingBalance=parseInt($('#aOpening').value,10)||0;
    if(acc){ acc.name=name; acc.openingBalance=openingBalance; acc.archived=$('#aArchived').checked; }
    else state.accounts.push({id:uid(),name,type:'custom',openingBalance,archived:false});
    saveState(); closeModal(); render(); toast(s.saved); };
}
function openTransferModal(){
  const s=t(), today=todayIso();
  openModal(`<h2>Withdraw / Transfer</h2><p class="muted">Bank/wallet → Cash. Not an expense — only balances move (any fee is deducted from the source account).</p><form id="trForm">
    <label for="trFrom">${esc(s.from)}</label><select id="trFrom">${accountOptions('bank')}</select>
    <label for="trTo">${esc(s.to)}</label><select id="trTo">${accountOptions('cash')}</select>
    ${currencyField('trCurrency','NPR')}
    <label for="trAmount">${esc(s.amount)}</label><input autocomplete="off" id="trAmount" type="number" inputmode="numeric" min="1" required>
    <label for="trFee">Fee / charge (Rs, optional)</label><input autocomplete="off" id="trFee" type="number" inputmode="numeric" min="0" value="0">
    <label for="trLabel">${esc(s.label)}</label><input autocomplete="off" id="trLabel" placeholder="e.g. ATM withdrawal">
    <label for="trDate">${esc(s.date)}</label><input autocomplete="off" id="trDate" type="date" required value="${today}">
    <p id="trError" class="muted" role="alert"></p>
    <div class="row" style="margin-top:14px"><button class="btn secondary" type="button" id="trCancel">${esc(s.cancel)}</button>
    <button class="btn" type="submit">${esc(s.save)}</button></div></form>`);
  $('#trCancel').onclick=closeModal; bindConversion('trAmount','trCurrency');
  $('#trForm').onsubmit=e=>{ e.preventDefault();
    const originalAmount=parseInt($('#trAmount').value,10);
    const fee=Math.max(0,parseInt($('#trFee').value,10)||0);
    const fromAccountId=$('#trFrom').value, toAccountId=$('#trTo').value;
    if(!originalAmount||originalAmount<=0||fromAccountId===toAccountId){ $('#trError').textContent=s.invalidAmount; return; }
    const currency=$('#trCurrency').value;
    state.transfers.push({id:uid(),fromAccountId,toAccountId,amount:toNpr(originalAmount,currency),fee,
      currency,originalAmount,label:$('#trLabel').value.trim(),date:$('#trDate').value||today});
    saveState(); closeModal(); render(); toast(s.saved); };
}
function openUdharoModal(){
  const s=t(), today=todayIso();
  openModal(`<h2>${esc(s.addUdharo)}</h2><form id="uForm">
    <label for="uPerson">${esc(s.person)}</label><input autocomplete="off" id="uPerson" required>
    <label for="uDir">${esc(s.udharo)}</label><select id="uDir">
      <option value="lent">${esc(s.lent)}</option><option value="borrowed">${esc(s.borrowed)}</option></select>
    <label for="uAccount">${esc(s.account)}</label><select id="uAccount"><option value="">${esc(s.noAccount)}</option>${accountOptions('cash')}</select>
    ${currencyField('uCurrency','NPR')}
    <label for="uAmount">${esc(s.amount)}</label><input autocomplete="off" id="uAmount" type="number" inputmode="numeric" min="1" required>
    <label for="uDate">${esc(s.date)}</label><input autocomplete="off" id="uDate" type="date" required value="${today}">
    <label for="uDue">${esc(s.dueDate)}</label><input autocomplete="off" id="uDue" type="date">
    <div class="row" style="margin-top:14px"><button class="btn secondary" type="button" id="uCancel">${esc(s.cancel)}</button>
    <button class="btn" type="submit">${esc(s.save)}</button></div></form>`);
  $('#uCancel').onclick=closeModal; bindConversion('uAmount','uCurrency');
  $('#uForm').onsubmit=e=>{ e.preventDefault();
    const originalAmount=parseInt($('#uAmount').value,10), person=$('#uPerson').value.trim();
    if(!originalAmount||originalAmount<=0||!person) return;
    const currency=$('#uCurrency').value;
    state.udharo.push({id:uid(),person,direction:$('#uDir').value,amount:toNpr(originalAmount,currency),
      currency,originalAmount,accountId:$('#uAccount').value||null,date:$('#uDate').value||today,
      dueDate:$('#uDue').value||null,repayments:[]});
    saveState(); closeModal(); render(); toast(s.saved); };
}
function openRepayModal(u,existing){
  const s=t(), today=todayIso();
  const maxAllowed=udharoOutstanding(u)+(existing?existing.amount:0);
  openModal(`<h2>${esc(existing?s.edit:s.repay)} — ${esc(u.person)}</h2><form id="rForm">
    <p class="muted">${esc(s.remaining)} Rs ${fmtRs(maxAllowed)}</p>
    <label for="rAccount">${esc(s.account)}</label><select id="rAccount"><option value="">${esc(s.noAccount)}</option>${accountOptions(existing?(existing.accountId||u.accountId||'cash'):(u.accountId||'cash'))}</select>
    <label for="rAmount">${esc(s.amount)} (Rs)</label><input autocomplete="off" id="rAmount" type="number" inputmode="numeric" min="1" max="${maxAllowed}" required value="${existing?existing.amount:maxAllowed}">
    <label for="rDate">${esc(s.date)}</label><input autocomplete="off" id="rDate" type="date" required value="${existing?existing.date:today}">
    <div class="row" style="margin-top:14px"><button class="btn secondary" type="button" id="rCancel">${esc(s.cancel)}</button>
    <button class="btn" type="submit">${esc(s.save)}</button></div></form>`);
  $('#rCancel').onclick=closeModal;
  $('#rForm').onsubmit=e=>{ e.preventDefault();
    const amount=Math.min(maxAllowed,parseInt($('#rAmount').value,10)||0); if(amount<=0) return;
    u.repayments=u.repayments||[];
    const data={amount,accountId:$('#rAccount').value||null,date:$('#rDate').value||today};
    if(existing) Object.assign(existing,data);
    else u.repayments.push({id:uid(),...data});
    saveState(); closeModal(); render(); toast(s.saved); };
}

function renderSettings(){
  const s=t(), st=state.settings;
  const br=typeof window!=='undefined'&&window.AndroidBridge?window.AndroidBridge:null;
  let bioOn=false, privOn=false, lockTimeout=0;
  try{ bioOn=Boolean(br&&br.biometricLockEnabled&&br.biometricLockEnabled()); }catch(_){}
  try{ privOn=Boolean(br&&br.privacyScreenEnabled&&br.privacyScreenEnabled()); }catch(_){}
  try{ lockTimeout=sanitizeLockTimeoutSec(br&&br.getLockTimeout?br.getLockTimeout():0); }catch(_){}
  const hasTimeoutApi=Boolean(br&&br.setLockTimeout);
  const hasPrivApi=Boolean(br&&br.setPrivacyScreen);
  const hasLockNowApi=Boolean(br&&br.lockNow);
  $('#app').innerHTML = `<h1>${esc(s.settings)}</h1>${segHtml('set',[['general','General'],['updates','Updates'],['backup','Backup']],'general')}
    <section class="card" data-panel="set:general">
      <div class="switch-row"><span>${esc(s.language)}</span>
        <div class="pill-toggle" id="langSel"><button type="button" data-v="en" class="${st.lang==='en'?'on':''}">English</button><button type="button" data-v="ne" class="${st.lang==='ne'?'on':''}">नेपाली</button></div></div>
      <div class="switch-row"><span>Mode</span>
        <div class="pill-toggle" id="modeSel"><button type="button" data-v="student" class="${st.mode!=='family'?'on':''}">Student</button><button type="button" data-v="family" class="${st.mode==='family'?'on':''}">Family</button></div></div>
      <div class="switch-row"><span>${esc(s.theme)}</span><input autocomplete="off" type="checkbox" id="themeCb" ${st.theme==='dark'?'checked':''}></div>
      <div class="switch-row"><span>Bank/wallet notification reader</span><button type="button" class="btn small secondary" id="notifAccess">Enable</button></div>
      <div class="switch-row"><span>Accent colour</span><div style="display:flex;gap:8px">${[['#ea580c','Orange'],['#16a34a','Green'],['#2563eb','Blue'],['#db2777','Pink'],['#0f766e','Teal'],['#292524','Black']].map(([c,n])=>`<button type="button" data-accent="${c}" aria-label="${n}" style="width:34px;height:34px;border-radius:50%;background:${c};border:3px solid ${(st.accent||'#ea580c')===c?'var(--text)':'transparent'}"></button>`).join('')}</div></div>
      <div class="switch-row"><span>${esc(s.reminder)}</span><input autocomplete="off" type="checkbox" id="remCb" ${st.reminder?'checked':''}></div>
      <div class="switch-row"><span>${esc(s.reminderTime)}</span><input autocomplete="off" type="time" id="remTime" value="${esc(st.reminderTime)}" style="width:auto"></div>
    </section>
    <section class="card" data-panel="set:general"><h2>${esc(s.privacyLock)}</h2>
      <div class="switch-row"><span>${esc(s.hideAmounts)}</span><input autocomplete="off" type="checkbox" id="hideAmtCb" ${st.hideAmounts?'checked':''}></div>
      <div class="switch-row"><span>${esc(s.biometricLock)}</span><input autocomplete="off" type="checkbox" id="bioCb" ${bioOn?'checked':''}></div>
      ${hasTimeoutApi?`<div class="switch-row"><span>${esc(s.relockAfter)}</span><select id="lockTimeoutSel" style="width:auto">
        <option value="0" ${lockTimeout===0?'selected':''}>Immediate</option>
        <option value="30" ${lockTimeout===30?'selected':''}>30 sec</option>
        <option value="60" ${lockTimeout===60?'selected':''}>1 min</option>
        <option value="300" ${lockTimeout===300?'selected':''}>5 min</option>
      </select></div>`:''}
      ${hasPrivApi?`<div class="switch-row"><span>${esc(s.blockScreenshots)}</span><input autocomplete="off" type="checkbox" id="privScreenCb" ${privOn?'checked':''} ${bioOn?'disabled':''}></div>`:''}
      ${hasLockNowApi&&bioOn?`<button class="btn secondary block" id="lockNowBtn" type="button" style="margin-top:10px">${esc(s.lockNow)}</button>`:''}
    </section>
    <section class="card" data-panel="set:updates"><h2>App updates</h2>
      <p class="muted" id="updateInfo">Basic updates download over the air (OTA) inside the app. Feature updates download the APK file and open Android installer. Updates are signature-checked; your hisab is never sent anywhere.</p>
      <button class="btn block" id="checkUpdates" type="button">Check for updates</button>
      <button class="btn secondary block" id="resetOta" type="button" style="margin-top:10px" hidden>Reset basic OTA to bundled version</button>
      <p class="muted">Install feature APK over the old app — do not uninstall first and do not clear app data. Same app + same signing key keeps your daily hisab. A copy of yesterday's hisab is also kept automatically on this phone.</p>
      <button class="btn secondary block" id="expJsonTop" type="button">Download backup before update</button>
      ${(()=>{try{return localStorage.getItem('aaja-kati-prev-state')?'<button class="btn secondary block" id="restorePrev" type="button" style="margin-top:10px">Restore automatic backup ('+esc(localStorage.getItem('aaja-kati-prev-day')||'')+')</button>':'';}catch(e){return '';}})()}
    </section>
    <section class="card" data-panel="set:backup"><h2>${esc(s.backup)}</h2>
      <div class="row"><button class="btn secondary" id="expJson" type="button">${esc(s.exportJson)}</button>
      <button class="btn secondary" id="expCsv" type="button">${esc(s.exportCsv)}</button></div>
      <p class="muted" style="font-size:12.5px;margin-top:8px">${esc(s.plainExportWarn)}</p>
      <label for="impFile">${esc(s.importJson)}</label><input autocomplete="off" type="file" id="impFile" accept="application/json,.json">
      <h3 style="margin-top:18px">${esc(s.encryptedBackup)}</h3>
      <label for="backupPass">${esc(s.passphrase)}</label>
      <input id="backupPass" type="password" autocomplete="new-password">
      <button class="btn secondary block" id="expEncrypted" type="button" style="margin-top:10px">${esc(s.exportEncrypted)}</button>
      <p class="muted">${esc(s.privacy)}</p>
    </section>
    <section class="card" data-panel="set:backup"><p>${esc(s.privacy)}</p><p class="muted">${esc(s.installHint)}</p>
      <p><a href="https://outrank.raviyadav.com.np" rel="noopener">${esc(s.outrank)}</a></p>
      <button class="btn secondary block" id="saveReceiptsBtn" type="button">Save all receipts to device storage</button>
      ${state.cycles.some(c=>c.demo)?`<button class="btn secondary block" id="delDemo" type="button">${esc(s.deleteDemo)}</button>`:''}
      <button class="btn danger block" id="delAll" type="button" style="margin-top:10px">${esc(s.deleteAll)}</button>
    </section>`;
  bindSeg('set','general');
  document.querySelectorAll('#langSel button').forEach(b=>b.onclick=()=>{ st.lang=b.dataset.v; saveState(); render(); });
  document.querySelectorAll('#modeSel button').forEach(b=>b.onclick=()=>{ st.mode=b.dataset.v; saveState(); render(); toast(st.mode==='family'?'Family mode on':'Student mode on'); });
  const ha=$('#hideAmtCb'); if(ha) ha.onchange=e=>{ st.hideAmounts=e.target.checked; saveState(); applyPrivacyUi(); };
  window.__aajaBiometric=(ok,enabled)=>{
    const curEl=$('#bioCb');
    let next=typeof enabled==='boolean'?enabled:false;
    if(typeof enabled!=='boolean'){
      try{ next=Boolean(window.AndroidBridge&&AndroidBridge.biometricLockEnabled&&AndroidBridge.biometricLockEnabled()); }
      catch(_){ next=curEl?curEl.checked:false; }
    }
    if(curEl){ curEl.disabled=false; curEl.checked=next; }
    if(!ok){ toast('Biometric lock not changed'); return; }
    toast(next?'Biometric lock on':'Biometric lock off');
    if(view==='settings') render();
  };
  const bio=$('#bioCb'); if(bio) bio.onchange=()=>{
    const want=bio.checked;
    if(!(window.AndroidBridge&&AndroidBridge.setBiometricLock)){ bio.checked=false; toast('Android app update needed'); return; }
    if(want && AndroidBridge.biometricAvailable && !AndroidBridge.biometricAvailable()){ bio.checked=false; toast('Set fingerprint/face or PIN in phone Settings first'); return; }
    bio.disabled=true;
    try{ AndroidBridge.setBiometricLock(want); }
    catch(_){ bio.disabled=false; bio.checked=!want; toast('Biometric lock not changed'); }
  };
  const lto=$('#lockTimeoutSel'); if(lto) lto.onchange=e=>{
    const sec=sanitizeLockTimeoutSec(e.target.value);
    try{ if(window.AndroidBridge&&AndroidBridge.setLockTimeout) AndroidBridge.setLockTimeout(sec); toast('Auto-lock updated'); }catch(_){}
  };
  const psc=$('#privScreenCb'); if(psc) psc.onchange=e=>{
    try{ if(window.AndroidBridge&&AndroidBridge.setPrivacyScreen) AndroidBridge.setPrivacyScreen(e.target.checked); toast(e.target.checked?'Screenshots blocked':'Screenshots allowed'); }catch(_){}
  };
  const lnb=$('#lockNowBtn'); if(lnb) lnb.onclick=()=>{ try{ if(window.AndroidBridge&&AndroidBridge.lockNow) AndroidBridge.lockNow(); }catch(_){} };
  const na=$('#notifAccess'); if(na) na.onclick=()=>{ if(window.AndroidBridge&&AndroidBridge.openNotificationAccess) AndroidBridge.openNotificationAccess(); else toast('Android app only'); };
  document.querySelectorAll('[data-accent]').forEach(b=>b.onclick=()=>{st.accent=b.dataset.accent;saveState();applyAccent();render();});
  $('#themeCb').onchange=e=>{ st.theme=e.target.checked?'dark':'light'; saveState(); render(); };
  $('#remCb').onchange=async e=>{
    st.reminder=e.target.checked; saveState();
    if(st.reminder && 'Notification' in window && Notification.permission==='default'){
      const p = await Notification.requestPermission();
      if(p!=='granted') toast(s.notifDenied);
    }
    render();
  };
  $('#remTime').onchange=e=>{ st.reminderTime=e.target.value||'20:00'; saveState(); };
  try{
    if(window.AndroidBridge && AndroidBridge.getUpdateInfo){
      const info=JSON.parse(AndroidBridge.getUpdateInfo());
      $('#updateInfo').textContent=`Android ${info.nativeVersion} · Basic ${info.basicVersion}${info.otaApplied?' (OTA)':''}. Basic updates download over the air inside the app. Feature updates download the APK and open Android installer.`;
      if(info.otaApplied) $('#resetOta').hidden=false;
    }
  }catch(e){}
  $('#checkUpdates').onclick=async ()=>{
    if(window.AndroidBridge && AndroidBridge.checkUpdates){ AndroidBridge.checkUpdates(); return; }
    try{
      const m=await (await fetch('update.json?t='+Date.now(),{cache:'no-store'})).json();
      toast(`Latest feature version ${m.feature.version}; web basic ${m.basic.version} updates automatically on refresh.`);
    }catch(e){ toast('Update check failed'); }
  };
  $('#resetOta').onclick=()=>{ if(window.AndroidBridge && AndroidBridge.resetOta) AndroidBridge.resetOta(); };
  $('#expJson').onclick=async ()=>download('aaja-kati-backup.json', JSON.stringify(await stateForBackup()), 'application/json');
  $('#expJsonTop').onclick=async ()=>download('aaja-kati-backup.json', JSON.stringify(await stateForBackup()), 'application/json');
  const rp=$('#restorePrev'); if(rp) rp.onclick=()=>{ try{
    const migrated=migrateState(JSON.parse(localStorage.getItem('aaja-kati-prev-state')));
    if(!migrated) throw new Error('bad'); state=migrated; view='home'; saveState(); render(); toast(s.imported);
  }catch(e){ toast(s.importFail); } };
  $('#expCsv').onclick=()=>{
    download('aaja-kati.csv', buildCsvExport(state), 'text/csv');
  };
  $('#expEncrypted').onclick=async ()=>{
    const passEl=$('#backupPass'), btn=$('#expEncrypted');
    const pass=passEl.value;
    if(!pass || pass.length<6){ toast(s.passphrase+' (6+)'); return; }
    if(btn.disabled) return;
    btn.disabled=true;
    try{
      const enc=await encryptBackup(await stateForBackup(),pass);
      download('aaja-kati-backup-encrypted.json', JSON.stringify(enc,null,2),'application/json');
      passEl.value='';
      toast('Encrypted backup downloaded');
    }catch(err){ toast(s.importFail); }
    finally{ btn.disabled=false; }
  };
  $('#impFile').onchange=e=>{
    const file=e.target.files[0]; e.target.value=''; if(!file) return;
    const finishImport=async p=>{
      const migrated=migrateState(p); if(!migrated) throw new Error('bad');
      state=migrated; const n=normalizeReceipts(state); await Promise.all(n.jobs); await preloadReceipts(state);
      view='home'; saveState(); render(); toast(s.imported);
    };
    file.text().then(async txt=>{
      try{
        const p=JSON.parse(txt);
        if(p && p.format==='aaja-kati-encrypted-v1'){
          if(!validateEncryptedPayload(p)){ toast(s.importFail); return; }
          const passEl=$('#backupPass');
          const pass=passEl?passEl.value:'';
          if(pass){
            try{ await finishImport(await decryptBackup(p,pass)); passEl.value=''; return; }
            catch(_){ toast('Wrong passphrase or corrupted backup'); return; }
          }
          openModal(`<h2>${esc(s.encryptedBackup)}</h2>
            <p class="muted">${esc(s.passphrase)}</p>
            <input id="impPassInput" type="password" autocomplete="current-password" placeholder="${esc(s.passphrase)}">
            <p id="impPassErr" class="muted" role="alert"></p>
            <div class="row" style="margin-top:14px">
              <button class="btn secondary" type="button" id="impPassCancel">${esc(s.cancel)}</button>
              <button class="btn" type="button" id="impPassOk">${esc(s.importJson)}</button>
            </div>`);
          $('#impPassCancel').onclick=closeModal;
          const runDecrypt=async ()=>{
            const okBtn=$('#impPassOk'), pwEl=$('#impPassInput'), errEl=$('#impPassErr');
            if(okBtn.disabled) return;
            const pw=pwEl.value;
            if(!pw){ errEl.textContent=s.passphrase; return; }
            okBtn.disabled=true; errEl.textContent='';
            try{
              await finishImport(await decryptBackup(p,pw));
              pwEl.value='';
              closeModal();
            }catch(_){ errEl.textContent='Wrong passphrase or corrupted backup'; okBtn.disabled=false; }
          };
          $('#impPassOk').onclick=runDecrypt;
          $('#impPassInput').onkeydown=ev=>{ if(ev.key==='Enter'){ ev.preventDefault(); runDecrypt(); } };
          setTimeout(()=>{ const el=$('#impPassInput'); if(el) el.focus({preventScroll:true}); },50);
          return;
        }
        await finishImport(p);
      }catch(err){ toast(s.importFail); }
    });
  };
  const sr=$('#saveReceiptsBtn'); if(sr) sr.onclick=()=>{
    const receipts=state.cycles.flatMap(c=>c.entries||[]).filter(e=>e.receiptId||e.receipt);
    if(!receipts.length){ toast('No receipts attached yet'); return; }
    (async()=>{ let saved=0;
      for(const e of receipts){ const rd=receiptDataFor(e)||await receiptVaultGet(e.receiptId); if(rd&&saveReceiptToDevice(e,rd)) saved++; }
      toast(`Saved ${saved} receipt${saved>1?'s':''} to device storage`);
    })();
  };
  const dd=$('#delDemo'); if(dd) dd.onclick=deleteDemo;
  $('#delAll').onclick=()=>{ openConfirm(s.deleteAll,s.confirmDeleteAll,s.delete,async ()=>{ state=defaultState(); view='home'; await receiptVaultClear(); saveState(); render(); },true); };
}
function csvCell(v){
  const s=String(v??'').replace(/^[=+\-@]/,"'$&").replace(/"/g,'""');
  return `"${s}"`;
}
function fmtNptTime(ts){
  if(!ts) return '';
  try{ return new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kathmandu',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(ts)); }
  catch(_){ return ''; }
}
function buildCsvExport(st){
  st=st||state;
  const accName=id=>{ const a=(st.accounts||[]).find(x=>x.id===id); return a?a.name:''; };
  const rows=[['section','date_bs','date_ad','time','kind','label','category','account','member','note','currency','original_amount','amount_npr','fee_npr']];
  (st.cycles||[]).forEach(c=>(c.entries||[]).forEach(e=>{
    const cat=(c.fixed||[]).find(f=>f.id===e.categoryId);
    rows.push(['cycle',fmtBs(e.date,'en'),e.date,fmtNptTime(e.createdAt),e.kind,csvCell(e.label),csvCell(cat?cat.name:''),csvCell(accName(e.accountId)),csvCell(e.member),csvCell(e.note),e.currency||'NPR',e.originalAmount??e.amount,e.amount,0]);
  }));
  (st.transfers||[]).forEach(tr=>{
    const label=`${accName(tr.fromAccountId)||'?'} -> ${accName(tr.toAccountId)||'?'}${tr.label?' ('+tr.label+')':''}`;
    rows.push(['transfer',fmtBs(tr.date,'en'),tr.date,'','transfer',csvCell(label),'',csvCell(accName(tr.fromAccountId)),'',csvCell(tr.label),tr.currency||'NPR',tr.originalAmount??tr.amount,tr.amount,tr.fee||0]);
  });
  (st.udharo||[]).forEach(u=>{
    rows.push(['udharo',fmtBs(u.date,'en'),u.date,'',u.direction,csvCell(u.person),'',csvCell(accName(u.accountId)),'',csvCell(u.dueDate?'due '+u.dueDate:''),u.currency||'NPR',u.originalAmount??u.amount,u.amount,0]);
    (u.repayments||[]).forEach(r=>{
      rows.push(['udharo_repayment',fmtBs(r.date,'en'),r.date,'',u.direction==='lent'?'repaid_in':'repaid_out',csvCell(u.person),'',csvCell(accName(r.accountId||u.accountId)),'','','NPR',r.amount,r.amount,0]);
    });
  });
  (st.events||[]).forEach(ev=>(ev.items||[]).forEach(it=>(it.payments||[]).forEach(p=>{
    rows.push(['event',fmtBs(p.date,'en'),p.date,'','advance',csvCell(`${ev.name} - ${it.name}`),csvCell(ev.name),csvCell(accName(p.accountId)),'','','NPR',p.amount,p.amount,0]);
  })));
  (st.agriculture||[]).forEach(a=>{
    rows.push(['agriculture',fmtBs(a.date,'en'),a.date,'',a.kind||'expense',csvCell(a.label),csvCell(`${a.category||'Other'} (${a.crop||'General'})`),csvCell(accName(a.accountId)),'','',a.currency||'NPR',a.originalAmount??a.amount,a.amount,0]);
  });
  return rows.map(r=>r.join(',')).join('\n');
}
function b64encode(buf){ const u=new Uint8Array(buf); let out=''; for(let i=0;i<u.length;i+=32768) out+=String.fromCharCode.apply(null,u.subarray(i,i+32768)); return btoa(out); }
function b64decode(str){ return Uint8Array.from(atob(str),c=>c.charCodeAt(0)); }
function sanitizeLockTimeoutSec(v){
  const n=Number(v);
  return (n===30||n===60||n===300)?n:0;
}
function shouldRelockAfter(lastBgMs, nowMs, timeoutSec){
  if(!(lastBgMs>0)) return false;
  const limitMs=sanitizeLockTimeoutSec(timeoutSec)*1000;
  return (nowMs-lastBgMs)>=limitMs;
}
function validateEncryptedPayload(p){
  if(!p||p.format!=='aaja-kati-encrypted-v1') return false;
  if(typeof p.salt!=='string'||typeof p.iv!=='string'||typeof p.data!=='string') return false;
  try{
    return b64decode(p.salt).length>=16 && b64decode(p.iv).length===12 && b64decode(p.data).length>=16;
  }catch(_){ return false; }
}
async function backupKey(passphrase, salt){
  const base=await crypto.subtle.importKey('raw',new TextEncoder().encode(passphrase),'PBKDF2',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:210000,hash:'SHA-256'},base,
    {name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
async function encryptBackup(obj, passphrase){
  const salt=crypto.getRandomValues(new Uint8Array(16));
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const key=await backupKey(passphrase,salt);
  const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,
    new TextEncoder().encode(JSON.stringify(obj)));
  return {format:'aaja-kati-encrypted-v1',salt:b64encode(salt),iv:b64encode(iv),data:b64encode(cipher)};
}
async function decryptBackup(payload, passphrase){
  const key=await backupKey(passphrase,b64decode(payload.salt));
  const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:b64decode(payload.iv)},key,b64decode(payload.data));
  return JSON.parse(new TextDecoder().decode(plain));
}

function receiptFileName(entry,data){
  const mime=(String(data||receiptDataFor(entry)).match(/^data:([^;]+)/)||[])[1]||'image/jpeg';
  const ext=mime==='application/pdf'?'pdf':mime==='image/png'?'png':'jpg';
  const label=String(entry.label||'receipt').replace(/[^\w -]+/g,'').trim().replace(/\s+/g,'-')||'receipt';
  return {name:`${entry.date||todayIso()}-${label}-Rs${entry.amount||0}.${ext}`,mime};
}
function saveReceiptToDevice(entry,data){
  const rd=data||receiptDataFor(entry);
  if(!entry||!rd) return '';
  const {name,mime}=receiptFileName(entry,rd);
  const base64=String(rd).split(',')[1]||'';
  if(window.AndroidBridge && AndroidBridge.saveReceipt){
    return AndroidBridge.saveReceipt(name,mime,base64)||'';
  }
  const bytes=Uint8Array.from(atob(base64),c=>c.charCodeAt(0));
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([bytes],{type:mime})); a.download=name; a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),2000);
  return 'Downloads';
}

function makeStatementPdf(rows,from,to,grand){
  const escPdf=t=>String(t).replace(/[^\x20-\x7E]/g,'').replace(/\\/g,'\\\\').replace(/\(/g,'\\(').replace(/\)/g,'\\)');
  const gen=new Date().toLocaleString();
  const pages=[]; { let pg=[],y=704,cur='';
    rows.forEach(e=>{ const need=(e.date!==cur?22:0)+20;
      if(pg.length && y-need<92){ pages.push(pg); pg=[]; y=704; cur=''; }
      if(e.date!==cur){ cur=e.date; y-=22; } y-=20; pg.push(e); });
    if(pg.length||!pages.length) pages.push(pg); }
  const streams=pages.map((pg,pi)=>{
    let c='';
    const txt=(x,y,size,str,bold,color)=>{ c+=`BT /${bold?'F2':'F1'} ${size} Tf ${color||'0.15 0.12 0.1'} rg ${x} ${y} Td (${escPdf(str)}) Tj ET\n`; };
    // header band + logo mark
    c+='0.92 0.35 0.05 rg 0 762 595 80 re f\n';
    c+='1 1 1 rg 40 782 44 44 re f\n';
    txt(50,798,20,'AK',true,'0.92 0.35 0.05');
    txt(98,806,22,'Aaja Kati?',true,'1 1 1');
    txt(98,784,11,'Expense Statement','', '1 0.9 0.82');
    txt(360,806,10,'Period: '+from+' to '+to,'','1 1 1');
    txt(360,788,10,'Generated: '+gen,'','1 0.9 0.82');
    // table header
    let y=730;
    c+='0.98 0.93 0.86 rg 40 '+(y-6)+' 515 24 re f\n';
    txt(48,y,10,'DATE',true); txt(150,y,10,'TIME',true); txt(220,y,10,'ITEM',true); txt(470,y,10,'AMOUNT (Rs)',true);
    y-=26; let cur='';
    pg.forEach(e=>{
      if(e.date!==cur){ cur=e.date; c+='0.99 0.96 0.90 rg 40 '+(y-5)+' 515 20 re f\n'; txt(48,y,10,fmtBs(cur,'en')+'  ('+cur+')',true,'0.92 0.35 0.05'); y-=22; }
      const tm=e.createdAt?new Date(e.createdAt).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'}):'-';
      txt(48,y,10,cur.slice(5)); txt(150,y,10,tm); txt(220,y,10,String(e.label||'-').slice(0,38));
      txt(500,y,10,(e.kind==='extra_in'?'+':'-')+' '+fmtRs(e.amount));
      c+='0.9 0.85 0.78 RG 0.5 w 40 '+(y-7)+' m 555 '+(y-7)+' l S\n'; y-=20;
    });
    if(pi===pages.length-1){ y-=8; c+='0.92 0.35 0.05 rg 40 '+(y-8)+' 515 30 re f\n';
      txt(48,y,12,'TOTAL EXPENSES',true,'1 1 1'); txt(470,y,12,'Rs '+fmtRs(grand),true,'1 1 1'); }
    txt(40,36,9,'Created by Ravi Yadav (github.com/08raviyadav)  ·  Page '+(pi+1)+' of '+pages.length,'','0.55 0.5 0.45');
    return c;
  });
  let objs=['<< /Type /Catalog /Pages 2 0 R >>',''];
  const pageIds=streams.map((_,i)=>3+i*2);
  objs[1]='<< /Type /Pages /Kids ['+pageIds.map(id=>id+' 0 R').join(' ')+'] /Count '+streams.length+' >>';
  streams.forEach((stream,i)=>{
    objs.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents '+(4+i*2)+' 0 R /Resources << /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> /F2 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >> >> >> >>');
    objs.push('<< /Length '+stream.length+' >>\nstream\n'+stream+'\nendstream'); });
  let pdf='%PDF-1.4\n'; const offs=[];
  objs.forEach((o,i)=>{ offs.push(pdf.length); pdf+=(i+1)+' 0 obj\n'+o+'\nendobj\n'; });
  const xref=pdf.length;
  pdf+='xref\n0 '+(objs.length+1)+'\n0000000000 65535 f \n'+offs.map(o=>String(o).padStart(10,'0')+' 00000 n ').join('\n')+'\ntrailer << /Size '+(objs.length+1)+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF';
  return pdf;
}
function downloadBinary(name, base64, type){
  if(window.AndroidBridge && AndroidBridge.saveBinary){
    const where=AndroidBridge.saveBinary(name,type,base64);
    if(where){ toast('Saved in '+where); return; }
  }
  if(window.AndroidBridge && AndroidBridge.saveReceipt){
    const where=AndroidBridge.saveReceipt(name,type,base64);
    if(where){ toast('Saved in '+where); return; }
  }
  const bytes=Uint8Array.from(atob(base64),c=>c.charCodeAt(0));
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([bytes],{type})); a.download=name; a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),2000);
}
function makeImagePdf(jpegPages){
  // Minimal PDF with one full-page JPEG per page. Canvas rendering keeps
  // Devanagari shaping correct where the built-in Helvetica PDF font cannot.
  const enc=new TextEncoder(); const chunks=[]; let len=0;
  const push=x=>{ const b=typeof x==='string'?enc.encode(x):x; chunks.push(b); len+=b.length; };
  const offsets=[];
  push('%PDF-1.4\n');
  const pageIds=jpegPages.map((_,i)=>3+i*3);
  const objs=[
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids ['+pageIds.map(id=>id+' 0 R').join(' ')+'] /Count '+jpegPages.length+' >>'
  ];
  jpegPages.forEach((jpg,i)=>{
    const pageId=3+i*3, contentId=pageId+1, imageId=pageId+2;
    objs.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents '+contentId+' 0 R /Resources << /XObject << /Im'+i+' '+imageId+' 0 R >> >> >>');
    const stream='q 595 0 0 842 0 0 cm /Im'+i+' Do Q\n';
    objs.push('<< /Length '+stream.length+' >>\nstream\n'+stream+'endstream');
    objs.push({dict:'<< /Type /XObject /Subtype /Image /Width 1240 /Height 1754 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+jpg.length+' >>',bytes:jpg});
  });
  objs.forEach((obj,i)=>{
    offsets[i]=len; push((i+1)+' 0 obj\n');
    if(typeof obj==='string') push(obj+'\n');
    else { push(obj.dict+'\nstream\n'); push(obj.bytes); push('\nendstream\n'); }
    push('endobj\n');
  });
  const xref=len;
  push('xref\n0 '+(objs.length+1)+'\n0000000000 65535 f \n');
  offsets.forEach(o=>push(String(o).padStart(10,'0')+' 00000 n \n'));
  push('trailer << /Size '+(objs.length+1)+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF');
  const out=new Uint8Array(len); let at=0;
  chunks.forEach(c=>{ out.set(c,at); at+=c.length; });
  return b64encode(out);
}
async function makeNepaliStatementPdf(rows,from,to,grand){
  const pages=[]; { let pg=[],y=325,cur='';
    rows.forEach(e=>{ const need=(e.date!==cur?52:0)+48;
      if(pg.length && y+need>1560){ pages.push(pg); pg=[]; y=325; cur=''; }
      if(e.date!==cur){ cur=e.date; y+=52; } y+=48; pg.push(e); });
    if(pg.length||!pages.length) pages.push(pg); }
  const jpegPages=[];
  for(let pi=0;pi<pages.length;pi++){
    const canvas=document.createElement('canvas'); canvas.width=1240; canvas.height=1754;
    const x=canvas.getContext('2d');
    x.fillStyle='#fffaf2'; x.fillRect(0,0,1240,1754);
    x.fillStyle='#ea580c'; x.fillRect(0,0,1240,170);
    x.fillStyle='#fff'; x.font='bold 54px sans-serif'; x.fillText('Aaja Kati?',70,78);
    x.font='30px sans-serif'; x.fillText(state.settings.lang==='ne'?'खर्च विवरण':'Expense Statement',70,128);
    x.font='26px sans-serif'; x.textAlign='right';
    x.fillText(from+'  →  '+to,1170,78); x.fillText(todayIso(),1170,128); x.textAlign='left';
    let y=245;
    x.fillStyle='#7c2d12'; x.font='bold 27px sans-serif';
    x.fillText(state.settings.lang==='ne'?'मिति':'Date',70,y);
    x.fillText(state.settings.lang==='ne'?'विवरण':'Item',330,y);
    x.textAlign='right'; x.fillText(state.settings.lang==='ne'?'रकम (रु)':'Amount (Rs)',1170,y); x.textAlign='left';
    y+=28; x.strokeStyle='#fed7aa'; x.beginPath(); x.moveTo(70,y); x.lineTo(1170,y); x.stroke(); y+=52;
    let cur='';
    pages[pi].forEach(e=>{
      if(e.date!==cur){ cur=e.date; x.fillStyle='#fff1e6'; x.fillRect(55,y-36,1130,48);
        x.fillStyle='#ea580c'; x.font='bold 27px sans-serif';
        x.fillText(fmtBs(cur,state.settings.lang)+'  ('+cur+')',70,y); y+=52; }
      x.fillStyle='#292524'; x.font='27px sans-serif';
      x.fillText(cur.slice(5),70,y);
      x.fillText(String(e.label||'-').slice(0,42),330,y);
      x.textAlign='right'; x.font='bold 27px sans-serif';
      x.fillText((e.kind==='extra_in'?'+':'−')+' '+fmtRs(e.amount),1170,y); x.textAlign='left';
      y+=48;
    });
    if(pi===pages.length-1){
      y+=18; x.fillStyle='#ea580c'; x.fillRect(55,y-42,1130,68);
      x.fillStyle='#fff'; x.font='bold 32px sans-serif';
      x.fillText(state.settings.lang==='ne'?'जम्मा खर्च':'TOTAL EXPENSES',70,y);
      x.textAlign='right'; x.fillText('Rs '+fmtRs(grand),1170,y); x.textAlign='left';
    }
    x.fillStyle='#78716c'; x.font='24px sans-serif';
    x.fillText('Created by Ravi Yadav (github.com/08raviyadav) · '+(pi+1)+' / '+pages.length,70,1695);
    const dataUrl=canvas.toDataURL('image/jpeg',0.88);
    jpegPages.push(Uint8Array.from(atob(dataUrl.split(',')[1]),c=>c.charCodeAt(0)));
  }
  return makeImagePdf(jpegPages);
}
async function downloadStatementPdf(name,rows,from,to,grand){
  const needsUnicode=state.settings.lang==='ne'||rows.some(e=>/[^\x00-\x7F]/.test(e.label||''));
  if(needsUnicode && typeof document!=='undefined'){
    downloadBinary(name,await makeNepaliStatementPdf(rows,from,to,grand),'application/pdf');
  } else {
    download(name,makeStatementPdf(rows,from,to,grand),'application/pdf');
  }
}
function download(name, content, type){
  if(window.AndroidBridge && AndroidBridge.saveFile){ AndroidBridge.saveFile(name,content,type); return; }
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([content],{type})); a.download=name; a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),2000);
}
function endCycleAndStartNew(){
  const cycle=activeCycle(); if(!cycle) return;
  const doClose=()=>{
    cycle.closedAt=new Date().toISOString();
    state.activeCycleId=null; view='home'; saveState();
    render(); window.scrollTo(0,0);
  };
  /* Ending early is one tap in Cycle summary — confirm so an accidental
     tap cannot close a running cycle. Past-end needs no confirm. */
  if(diffDays(cycle.end,todayIso())>=0){
    const msg=state.settings.lang==='ne'?'महिना अझै सकिएको छैन। सकाएर नयाँ सुरु गर्ने?':'This cycle has not ended yet. End it and start a new one?';
    openConfirm(t().endStart,msg,t().endStart,doClose,false);
    return;
  }
  doClose();
}

// ---------- Modals & toast ----------
typeof document!=='undefined'&&document.addEventListener('submit',e=>e.preventDefault(),true);
function openModal(html){ if(!document.body.classList.contains('modal-open')){ window.__modalScrollY=window.scrollY||0; document.body.style.top=(-window.__modalScrollY)+'px'; }
  document.body.classList.add('modal-open');
  if(window.visualViewport&&!window.__vvBound){ window.__vvBound=true; visualViewport.addEventListener('resize',()=>{ const m=document.querySelector('.modal'); if(m){m.style.maxHeight=(visualViewport.height-8)+'px'; const a=document.activeElement; if(a&&m.contains(a)) setTimeout(()=>a.scrollIntoView({block:'center'}),50);} const b=document.querySelector('.modal-back'); if(b) b.style.height=visualViewport.height+'px'; }); }
  $('#modalRoot').innerHTML = `<div class="modal-back" id="modalBack"><div class="modal" role="dialog" aria-modal="true"><div class="sheet-grab"></div>${html}</div></div>`;
  $('#modalBack').onclick = e=>{ if(e.target.id==='modalBack') closeModal(); };
  const modal=$('#modalRoot .modal'), grab=$('#modalRoot .sheet-grab');
  if(modal&&grab){ let sy=0,dy=0,drag=false,raf=0;
    const end=()=>{if(!drag)return;drag=false;if(raf){cancelAnimationFrame(raf);raf=0;}modal.style.transition='transform .2s ease';if(dy>90){modal.style.transform='translate3d(0,100%,0)';setTimeout(closeModal,180);}else{modal.style.transform='';setTimeout(()=>{if(!drag)modal.style.willChange='';},220);}};
    grab.addEventListener('touchstart',e=>{sy=e.touches[0].clientY;dy=0;drag=true;modal.style.willChange='transform';modal.style.transition='none';},{passive:true});
    grab.addEventListener('touchmove',e=>{if(!drag)return;dy=Math.max(0,e.touches[0].clientY-sy);e.preventDefault();if(!raf)raf=requestAnimationFrame(()=>{raf=0;modal.style.transform='translate3d(0,'+dy+'px,0)';});},{passive:false});
    grab.addEventListener('touchend',end); grab.addEventListener('touchcancel',end);
    grab.onclick=()=>{}; }
}
function closeModal(){ const y=window.__modalScrollY; window.__modalScrollY=null;
  document.body.classList.remove('modal-open'); document.body.style.top=''; $('#modalRoot').innerHTML='';
  if(y!=null) requestAnimationFrame(()=>window.scrollTo({top:y,left:0,behavior:'instant'})); }
function openConfirm(title, message, confirmLabel, onConfirm, danger){
  openModal(`<h2>${esc(title)}</h2><p class="muted">${esc(message)}</p>
    <div class="row" style="margin-top:16px">
      <button class="btn secondary" type="button" id="cfCancel">${esc(t().cancel)}</button>
      <button class="btn ${danger?'danger':''}" type="button" id="cfOk">${esc(confirmLabel||'Confirm')}</button>
    </div>`);
  $('#cfCancel').onclick=closeModal;
  $('#cfOk').onclick=()=>{ closeModal(); onConfirm&&onConfirm(); };
}
function currencyField(id, current){
  const s=t();
  return `<label for="${id}">${esc(s.currency)}</label>
    <select id="${id}">
      <option value="NPR" ${current!=='INR'?'selected':''}>${esc(s.npr)}</option>
      <option value="INR" ${current==='INR'?'selected':''}>${esc(s.inr)} · 1 ₹ = Rs 1.6</option>
    </select><p class="muted" id="${id}Conv"></p>`;
}
function bindConversion(amountId, currencyId){
  const upd=()=>{
    const amt=parseInt($('#'+amountId).value,10)||0, cur=$('#'+currencyId).value;
    const conv=$('#'+currencyId+'Conv'); if(conv) conv.textContent = cur==='INR' && amt>0 ? `₹${fmtRs(amt)} = Rs ${fmtRs(toNpr(amt,'INR'))}` : '';
  };
  $('#'+amountId).oninput=upd; $('#'+currencyId).onchange=upd; upd();
}

function openPasteMessageModal(){
  const s=t();
  openModal(`<h2>Paste bank / wallet message</h2>
    <p class="muted">Paste an eSewa, Khalti, FonePay or bank SMS/alert here. It is read only on this phone and shown for review before saving — nothing is uploaded, and no SMS permission is needed.</p>
    <form id="pasteForm"><label for="pasteText">Message</label>
    <textarea id="pasteText" rows="6" placeholder="e.g. Rs 800 paid to WorldLink via eSewa on 2026-12-07"></textarea>
    <p id="pasteError" class="muted" role="alert"></p>
    <div class="row" style="margin-top:14px"><button class="btn secondary" type="button" id="pasteCancel">${esc(s.cancel)}</button>
    <button class="btn" type="submit">Read message</button></div></form>`);
  $('#pasteCancel').onclick=closeModal;
  setTimeout(()=>$('#pasteText').focus({preventScroll:true}),50);
  $('#pasteForm').onsubmit=e=>{ e.preventDefault();
    const parsed=parsePaymentMessage($('#pasteText').value,state.accounts);
    if(!parsed){ $('#pasteError').textContent='Could not find an amount in that message. Check and try again.'; return; }
    const cycle=activeCycle();
    const cat=parsed.categoryKey?cycle.fixed.find(f=>f.name.toLowerCase().includes(parsed.categoryKey)):null;
    openEntryModal({...parsed,categoryId:cat?cat.id:null,date:parsed.date||todayIso()});
  };
}
function openSubscriptionModal(sub){
  const s=t(), cycle=activeCycle();
  openModal(`<h2>${sub?esc(s.edit):'Add subscription / bill'}</h2><form id="subForm" class="entry-form">
    <div class="amount-row"><select aria-label="Currency" disabled><option>Rs</option></select>
    <input autocomplete="off" id="subAmount" type="number" inputmode="numeric" min="1" required placeholder="0" value="${sub?sub.amount:''}" aria-label="Amount"></div>
    <input autocomplete="off" id="subName" required value="${esc(sub?sub.name:'')}" placeholder="What bill? e.g. Internet, Gym, Netflix" style="margin-top:12px;font-size:17px">
    <div class="form-grid">
      <div><label for="subEvery">Repeats</label><select id="subEvery">${[1,2,3,6,12].map(m=>`<option value="${m}" ${sub&&sub.everyMonths===m?'selected':''}>${m===1?'Every month':'Every '+m+' months'}</option>`).join('')}</select></div>
      <div><label for="subAccount">Account</label><select id="subAccount"><option value="">No account</option>${accountOptions(sub?sub.accountId:'cash')}</select></div>
    </div>
    <div class="form-grid">
      <div><label for="subLastPaid">Already paid on</label><input autocomplete="off" id="subLastPaid" type="date" value="${sub&&sub.lastPaid?sub.lastPaid:''}"></div>
      <div><label for="subDue">Next due <span class="muted" id="subDueBs"></span></label><input autocomplete="off" id="subDue" type="date" required value="${sub?sub.nextDue:todayIso()}"></div>
    </div>
    <p class="muted" style="margin:8px 0 0;font-size:13px">Already paid = reminder only, no expense added.</p>
    <label for="subCategory">Category</label><select id="subCategory"><option value="">Daily expense</option>${cycle.fixed.map(f=>`<option value="${f.id}" ${sub&&sub.categoryId===f.id?'selected':''}>${esc(f.name)}</option>`).join('')}</select>
    <div class="row" style="margin-top:14px"><button class="btn secondary" type="button" id="subCancel">${esc(s.cancel)}</button><button class="btn" type="submit">${esc(s.save)}</button></div></form>`);
  let dueManual=false;
  const upd=()=>{$('#subDueBs').textContent='· '+fmtBs($('#subDue').value,state.settings.lang);};
  const syncFromLastPaid=()=>{ if($('#subLastPaid').value && !dueManual){ $('#subDue').value=addBsMonths($('#subLastPaid').value,parseInt($('#subEvery').value,10)||1); upd(); } };
  $('#subDue').onchange=()=>{ dueManual=true; upd(); };
  $('#subLastPaid').onchange=()=>{ dueManual=false; syncFromLastPaid(); };
  $('#subEvery').onchange=syncFromLastPaid;
  upd(); $('#subCancel').onclick=closeModal;
  $('#subForm').onsubmit=e=>{e.preventDefault();
    const data={name:$('#subName').value.trim(),amount:parseInt($('#subAmount').value,10)||0,
      everyMonths:parseInt($('#subEvery').value,10)||1,nextDue:$('#subDue').value||todayIso(),
      accountId:$('#subAccount').value||null,categoryId:$('#subCategory').value||null,
      lastPaid:$('#subLastPaid').value||null};
    if(!data.name||data.amount<=0)return;
    if(sub) Object.assign(sub,data); else state.subscriptions.push({id:uid(),...data});
    saveState(); closeModal(); render(); toast(s.saved);};
}
function compressReceipt(file){
  return new Promise((resolve,reject)=>{
    const url=URL.createObjectURL(file); const img=new Image();
    img.onload=()=>{ try{
      const scale=Math.min(1,800/Math.max(img.width,img.height));
      const canvas=document.createElement('canvas');
      canvas.width=Math.max(1,Math.round(img.width*scale)); canvas.height=Math.max(1,Math.round(img.height*scale));
      canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);
      URL.revokeObjectURL(url); resolve(canvas.toDataURL('image/jpeg',0.72));
    }catch(err){ URL.revokeObjectURL(url); reject(err); } };
    img.onerror=()=>{ URL.revokeObjectURL(url); reject(new Error('image')); };
    img.src=url;
  });
}
function openEntryModal(opts){
  const s=t(), today=todayIso();
  const shownAmount = opts.currency==='INR' ? (opts.originalAmount||'') : (opts.amount||'');
  openModal(`<h2 class="sheet-title">${esc(opts.editingId?'Edit expense':(opts.kind==='extra_in'?s.addExtra:s.addEntry))}</h2>
    <form id="entryForm" class="entry-form">
      <div class="amount-row">
        <select id="eCurrency" aria-label="Currency"><option value="NPR" ${opts.currency!=='INR'?'selected':''}>NPR</option><option value="INR" ${opts.currency==='INR'?'selected':''}>INR</option></select>
        <input autocomplete="off" id="eAmount" type="number" inputmode="numeric" min="1" required placeholder="0" value="${shownAmount}" aria-label="Amount">
      </div>
      <input id="eLabel" type="text" placeholder="What for? e.g. Car practice" value="${esc(opts.label||'')}" autocomplete="off">
      ${(()=>{const bi=(opts.billItems&&opts.billItems.length?opts.billItems:(opts.id?(state.shopping.items||[]).filter(i=>i.entryId===opts.id):[]).map(i=>({name:i.name,qty:i.qty,unit:i.unit,amount:i.actualPrice||0})));return bi.length?`<div><b>Items in this bill</b>${bi.map((b,idx)=>`<div class="kv"><span>${esc(b.name)} · ${b.qty} ${esc(b.unit||'')}</span><input data-bill-amt="${idx}" type="number" value="${b.amount}" style="width:90px"></div>`).join('')}<p class="muted">Change item amount, total updates on save.</p></div>`:''})()}
      <button type="button" id="eNoteToggle" class="note-toggle" ${opts.note?'hidden':''}>+ Add note</button>
      <textarea id="eNote" rows="2" placeholder="Note (optional) — details…" autocomplete="off" ${opts.note?'':'hidden'}>${esc(opts.note||'')}</textarea>
      <div class="form-grid">
        ${opts.kind==='daily'?`<div><label for="eCategory">Category</label>
        <select id="eCategory"><option value="">Daily expense</option>
        ${sortedCategoriesByFrequency(activeCycle()).map(f=>`<option value="${f.id}" ${opts.categoryId===f.id?'selected':''}>${esc(f.name)}</option>`).join('')}${suggestedCategoryOptions(activeCycle())}</select></div>`:''}
        <div><label for="eAccount">Account</label>
        <select id="eAccount"><option value="">No account</option>
        ${state.accounts.filter(a=>!a.archived).map(a=>`<option value="${a.id}" ${opts.accountId===a.id?'selected':''}>${esc(a.name)}</option>`).join('')}</select></div>
      </div>
      ${opts.kind==='daily'?`<input id="eNewCategory" type="text" placeholder="Write new category name" autocomplete="off" hidden>`:''}
      <div class="form-grid">
        <div><label for="eDate">Date <span class="muted" id="eDateBs"></span></label>
        <input autocomplete="off" id="eDate" type="date" required value="${opts.date||today}"></div>
        ${opts.kind==='daily'&&isFamily()?`<div><label for="eMember">For whom?</label>
        <select id="eMember"><option value="">No tag</option>${MEMBERS.map(m=>`<option value="${m}" ${opts.member===m?'selected':''}>${m}</option>`).join('')}</select></div>`:`<div><label>Receipt</label><label class="receipt-btn" for="eReceipt">Upload PDF / photo</label></div>`}
      </div>
      ${opts.kind==='daily'&&isFamily()?`<label class="receipt-btn" for="eReceipt">Upload receipt PDF / photo</label>`:''}
      <input autocomplete="off" id="eReceipt" type="file" accept="image/*,application/pdf,.pdf,.jpg,.jpeg,.png" hidden>
      <p class="muted" id="receiptStatus"></p>
      <div id="receiptPreview">${(opts.receipt||receiptCache.get(opts.receiptId))?`${(opts.receipt||receiptCache.get(opts.receiptId)).startsWith('data:application/pdf')?'<p class="muted">Receipt PDF attached</p>':`<img class="receipt-full" src="${opts.receipt||receiptCache.get(opts.receiptId)}" alt="Receipt photo">`}<button class="btn secondary small" type="button" id="receiptRemove" style="margin-top:8px">Remove receipt</button>`:''}</div>
      ${(opts.kind==='daily'&&!opts.editingId)?`<div class="switch-row" style="padding:8px 0 4px"><span style="font-size:14px">Split bill → Udharo</span><input autocomplete="off" type="checkbox" id="eSplitToggle"></div>
      <div id="eSplitBox" hidden style="margin-bottom:8px"><input autocomplete="off" id="eSplitNames" type="text" placeholder="Friend names, comma separated (e.g. Ram, Sita)"><p class="muted" id="eSplitPreview" style="margin:4px 0 0;font-size:12.5px"></p></div>`:''}
      <p id="eError" class="muted" role="alert"></p>
      <div class="row" style="margin-top:14px">
        <button class="btn secondary" type="button" id="eCancel">${esc(s.cancel)}</button>
        <button class="btn" type="button" id="eSave">${esc(s.save)}</button>
      </div>
    </form>`);
  const upd=()=>{ $('#eDateBs').textContent='· '+fmtBs($('#eDate').value,state.settings.lang); };
  $('#eDate').onchange=upd; upd(); bindConversion('eAmount','eCurrency');
  $('#eLabel').onchange=()=>{
    const key=normalizeItemLabel($('#eLabel').value); if(!key) return;
    const past=state.cycles.flatMap(c=>(c.entries||[]).filter(e=>e.kind===opts.kind&&normalizeItemLabel(e.label)===key).map(e=>({c,e}))).pop();
    if(past){
      if(opts.kind==='daily' && past.e.categoryId && $('#eCategory')){
        const pcat=(past.c.fixed||[]).find(f=>f.id===past.e.categoryId);
        const match=pcat?activeCycle().fixed.find(f=>normalizeItemLabel(f.name)===normalizeItemLabel(pcat.name)):null;
        if(match) $('#eCategory').value=match.id;
      }
      if(past.e.accountId) $('#eAccount').value=past.e.accountId;
      if(!$('#eAmount').value) $('#eAmount').value=past.e.originalAmount||past.e.amount;
    }
  };
  $('#eCancel').onclick=closeModal;
  const nt=$('#eNoteToggle'); if(nt) nt.onclick=()=>{ nt.hidden=true; const n=$('#eNote'); n.hidden=false; n.focus({preventScroll:true}); };
  const eCat=$('#eCategory'); if(eCat) eCat.onchange=()=>{ const inp=$('#eNewCategory'); if(inp){ inp.hidden=eCat.value!=='create:__new'; if(!inp.hidden) inp.focus({preventScroll:true}); } };
  const updSplitPreview=()=>{
    const tg=$('#eSplitToggle'), box=$('#eSplitBox'), pr=$('#eSplitPreview');
    if(!tg||!box||!pr) return;
    box.hidden=!tg.checked;
    if(!tg.checked){ pr.textContent=''; return; }
    const total=toNpr(parseInt($('#eAmount').value,10)||0,$('#eCurrency').value);
    const names=($('#eSplitNames').value||'').split(',').map(x=>x.trim()).filter(Boolean);
    if(!names.length||total<=0){ pr.textContent='Enter friend names to preview each share.'; return; }
    const sp=computeSplitShares(total,names);
    pr.textContent=`Your share: Rs ${fmtRs(sp.myShare)} · Udharo lent: `+sp.friends.map(f=>`${f.name} Rs ${fmtRs(f.share)}`).join(', ');
  };
  if($('#eSplitToggle')){
    $('#eSplitToggle').onchange=updSplitPreview;
    $('#eSplitNames').oninput=updSplitPreview;
    $('#eAmount').addEventListener('input',updSplitPreview);
    $('#eCurrency').addEventListener('change',updSplitPreview);
  }
  let receiptData=opts.receipt||receiptCache.get(opts.receiptId)||null;
  const bindReceiptRemove=()=>{ const r=$('#receiptRemove'); if(r) r.onclick=()=>{ receiptData=null; $('#receiptPreview').innerHTML=''; $('#eReceipt').value=''; }; };
  bindReceiptRemove();
  const applyReceiptParsed=parsed=>{
    if(!parsed){ $('#receiptStatus').textContent='Receipt attached, but amount could not be read — please fill it manually.'; return; }
    if(parsed.label) $('#eLabel').value=parsed.label;
    if(parsed.amount){ $('#eAmount').value=parsed.amount; $('#eCurrency').value='NPR'; }
    if(parsed.date) { $('#eDate').value=parsed.date; upd(); }
    if(parsed.accountId) $('#eAccount').value=parsed.accountId;
    let catName='';
    if(opts.kind==='daily' && parsed.categoryKey){
      const cat=activeCycle().fixed.find(f=>f.name.toLowerCase().includes(parsed.categoryKey))
        || activeCycle().fixed.find(f=>parsed.categoryKey==='mess'&&/mess|food/i.test(f.name))
        || activeCycle().fixed.find(f=>parsed.categoryKey==='hostel'&&/hostel|rent/i.test(f.name))
        || activeCycle().fixed.find(f=>parsed.categoryKey==='groceries'&&/grocer|tarkari|kirana/i.test(f.name))
        || activeCycle().fixed.find(f=>parsed.categoryKey==='household'&&/household|ghar/i.test(f.name))
        || activeCycle().fixed.find(f=>parsed.categoryKey==='health'&&/medical|health|pharmacy/i.test(f.name));
      if(cat){ $('#eCategory').value=cat.id; catName=cat.name; }
    }
    bindConversion('eAmount','eCurrency');
    $('#receiptStatus').textContent=`Read from receipt: ${parsed.label} · Rs ${fmtRs(parsed.amount)}${catName?' · Category: '+catName:''}. Please check before saving.`;
  };
  $('#eReceipt').onchange=async e=>{ const file=e.target.files[0]; if(!file)return;
    const isPdf=file.type==='application/pdf'||/\.pdf$/i.test(file.name);
    $('#receiptStatus').textContent=isPdf?'Reading PDF receipt…':'Reading receipt photo (on this phone)…';
    try{
      if(isPdf){
        const buf=await file.arrayBuffer();
        const text=await extractPdfText(buf);
        if(file.size<=3*1024*1024){
          receiptData=await new Promise((res,rej)=>{ const r=new FileReader();
            r.onload=()=>res(r.result); r.onerror=rej; r.readAsDataURL(file); });
        } else receiptData=null;
        $('#receiptPreview').innerHTML=`<p class="muted">Receipt PDF${receiptData?' attached':' read (too large to attach)'}</p><button class="btn secondary small" type="button" id="receiptRemove" style="margin-top:8px">Remove receipt</button>`;
        bindReceiptRemove();
        applyReceiptParsed(parseReceiptText(text,state.accounts));
      } else {
        receiptData=await compressReceipt(file);
        $('#receiptPreview').innerHTML=`<img class="receipt-full" src="${receiptData}" alt="Receipt photo"><button class="btn secondary small" type="button" id="receiptRemove" style="margin-top:8px">Remove receipt</button>`;
        bindReceiptRemove();
        const text=await ocrReceiptImage(file,receiptData);
        applyReceiptParsed(parseReceiptText(text,state.accounts));
      }
    }catch(err){ $('#receiptStatus').textContent='Receipt attached, but it could not be read — please fill amount/category manually.'; }
  };
  if(opts.scanReceipt) setTimeout(()=>$('#eReceipt').click(),80);
  setTimeout(()=>{ const a=$('#eAmount'); a.focus({preventScroll:true}); a.select(); },50);
  let dupConfirmed=false;
  const saveEntry=e=>{ if(e) e.preventDefault(); try{
    const originalAmountRaw=parseInt($('#eAmount').value,10);
    if(!originalAmountRaw||originalAmountRaw<=0){ $('#eError').textContent=s.invalidAmount; return; }
    const currency=$('#eCurrency').value;
    let originalAmount=originalAmountRaw;
    let amount=toNpr(originalAmount,currency); // all totals stay in NPR
    const cycle=activeCycle();
    let entryCategoryId=opts.kind==='daily'?($('#eCategory').value||null):null;
    if(entryCategoryId&&entryCategoryId.startsWith('create:')){
      let name=entryCategoryId.slice(7);
      if(name==='__new') name=($('#eNewCategory').value||'').trim()||'Other';
      let cat=cycle.fixed.find(f=>f.name.toLowerCase()===name.toLowerCase());
      if(!cat){ cat={id:uid(),name,amount,recurring:false}; cycle.fixed.push(cat); }
      entryCategoryId=cat.id;
    }
    const receiptId=receiptData?(receiptData===(opts.receipt||receiptCache.get(opts.receiptId))&&opts.receiptId?opts.receiptId:uid()):null;
    if(receiptData&&receiptId) receiptVaultPut(receiptId,receiptData);
    const _ba=[...document.querySelectorAll('[data-bill-amt]')];
    let updatedBillItems=null;
    if(_ba.length){
      amount=_ba.reduce((a,x)=>a+Math.max(0,parseInt(x.value,10)||0),0);
      originalAmount=currency==='INR'?Math.round(amount/INR_TO_NPR):amount;
      const srcBill=(opts.billItems&&opts.billItems.length)?opts.billItems:(opts.id?(state.shopping.items||[]).filter(i=>i.entryId===opts.id).map(i=>({id:i.id,name:i.name,qty:i.qty,unit:i.unit,amount:i.actualPrice||0})):[]);
      updatedBillItems=srcBill.map((b,idx)=>{
        const nextAmt=Math.max(0,parseInt((_ba[idx]||{}).value,10)||0);
        if(b.id && state.shopping && Array.isArray(state.shopping.items)){
          const si=state.shopping.items.find(i=>i.id===b.id);
          if(si) si.actualPrice=nextAmt;
        }
        return {...b,amount:nextAmt};
      });
    }
    const splitOn=!opts.editingId && opts.kind==='daily' && $('#eSplitToggle') && $('#eSplitToggle').checked;
    const splitNames=splitOn?($('#eSplitNames').value||'').split(',').map(x=>x.trim()).filter(Boolean):[];
    const splitRes=(splitOn&&splitNames.length)?computeSplitShares(amount,splitNames):null;
    if(splitRes){
      amount=splitRes.myShare;
      originalAmount=currency==='INR'?Math.round(amount/INR_TO_NPR):amount;
    }
    const data={kind:opts.kind,label:$('#eLabel').value.trim(),amount,currency,originalAmount,date:$('#eDate').value||today,categoryId:entryCategoryId,member:opts.kind==='daily'&&$('#eMember')?($('#eMember').value||null):null,accountId:$('#eAccount').value||null,note:($('#eNote')?$('#eNote').value.trim():'')||null,receiptId,receipt:undefined};
    if(updatedBillItems) data.billItems=updatedBillItems;
    if(!opts.editingId && !dupConfirmed){
      const dup=findDuplicateEntry(state,data,null);
      if(dup){
        dupConfirmed=true;
        $('#eError').textContent=`Possible duplicate: "${dup.label}" Rs ${fmtRs(dup.amount)} already logged on ${fmtBs(dup.date,state.settings.lang)}. Tap again to save anyway.`;
        $('#eSave').textContent='Save anyway';
        return;
      }
    }
    let savedEntry=null;
    let targetCycle=cycle;
    if(opts.editingId){
      let found=cycle.entries.find(x=>x.id===opts.editingId);
      if(!found) for(const c of state.cycles){ found=(c.entries||[]).find(x=>x.id===opts.editingId); if(found){ targetCycle=c; break; } }
      if(found){ Object.assign(found,data); savedEntry=found; healMisplacedEntries(state); }
      else { targetCycle=ensureCycleForDate(state,data.date)||cycle; savedEntry={id:uid(),...data}; targetCycle.entries.push(savedEntry); }
    } else {
      targetCycle=(data.date<cycle.start?ensureCycleForDate(state,data.date):state.cycles.find(c=>data.date>=c.start&&data.date<=c.end))||cycle;
      if(targetCycle!==cycle && data.categoryId){ const cat=cycle.fixed.find(f=>f.id===data.categoryId); if(cat) data.categoryId=categoryIdForCycle(targetCycle,cat.name); }
      savedEntry={id:uid(),...data};
      targetCycle.entries.push(savedEntry);
      if(splitRes && splitRes.friends.length){
        state.udharo=Array.isArray(state.udharo)?state.udharo:[];
        splitRes.friends.forEach(f=>{
          state.udharo.push({id:uid(),person:f.name,direction:'lent',amount:f.share,currency:'NPR',originalAmount:f.share,accountId:data.accountId||null,date:data.date,dueDate:null,note:data.label?`Split: ${data.label}`:'Split bill',repayments:[]});
        });
      }
    }
    if(data.kind==='extra_in' && targetCycle) targetCycle.expenseOnly=false;
    const chosenCat=data.categoryId ? ((targetCycle.fixed||[]).find(f=>f.id===data.categoryId)||(cycle.fixed||[]).find(f=>f.id===data.categoryId)) : null;
    const key=normalizeItemLabel(data.label);
    const otherMatches=(data.kind==='daily'&&key&&(chosenCat||data.member))
      ? state.cycles.flatMap(c=>(c.entries||[]).filter(x=>x!==savedEntry&&x.kind==='daily'&&normalizeItemLabel(x.label)===key).map(x=>{
          const xc=(c.fixed||[]).find(f=>f.id===x.categoryId);
          return (chosenCat&&(!xc||normalizeItemLabel(xc.name)!==normalizeItemLabel(chosenCat.name)))||(data.member&&x.member!==data.member);
        })).filter(Boolean).length
      : 0;
    if(typeof opts.onSave==='function') opts.onSave();
    saveState(); closeModal(); render();
    let msg=splitRes?`Saved · split with ${splitRes.friends.length} (Udharo added)`:s.saved;
    if(receiptData && receiptData!==(opts.receipt||receiptCache.get(opts.receiptId))){
      const where=saveReceiptToDevice(savedEntry,receiptData);
      if(where) msg='Saved · receipt in '+where;
    }
    if(otherMatches>0){
      toast(msg,`Update ${otherMatches} older`,()=>{
        rectifySameItemEntries(state,data.label,chosenCat?chosenCat.name:null,data.member||null);
        saveState(); render(); toast(`Updated ${otherMatches} older item(s)`);
      });
    } else toast(msg); }catch(err){ $('#eError').textContent='Save failed: '+(err&&err.message||err); } };
  $('#entryForm').onsubmit=saveEntry; $('#eSave').onclick=saveEntry;
}
function openFixedModal(fixed){
  const s=t();
  openModal(`<h2>${esc(fixed?s.edit:s.addFixed)}</h2>
    <form id="fixedForm">
      <div class="chips" style="margin:0 0 6px">${monthlyCategories().map(c=>`<button type="button" class="chip" data-cat="${esc(c)}">${esc(c)}</button>`).join('')}</div>
      <label for="fName">${esc(s.categoryName)}</label><input autocomplete="off" id="fName" type="text" required value="${esc(fixed?fixed.name:'')}" placeholder="e.g. Gym">
      ${currencyField('fCurrency', fixed?fixed.currency:'NPR')}
      <div class="switch-row"><span>${esc(s.recurring)}</span><input autocomplete="off" type="checkbox" id="fRecurring" ${!fixed||fixed.recurring!==false?'checked':''}></div>
      <label for="fPayType">Payment type</label>
      <select id="fPayType"><option value="monthly" ${fixed&&fixed.prepaid?'':'selected'}>Monthly budget</option>
      <option value="prepaid" ${fixed&&fixed.prepaid?'selected':''}>Prepaid — paid for many months (e.g. Gym Rs 2,500 / 3 months)</option></select>
      <div id="fPrepaidFields" ${fixed&&fixed.prepaid?'':'hidden'}>
        <label for="fMonths">Months covered</label>
        <select id="fMonths">${[2,3,4,6,9,12].map(m=>`<option value="${m}" ${fixed&&fixed.prepaid&&fixed.prepaid.months===m?'selected':''}>${m} months</option>`).join('')}</select>
        <label for="fStart">Paid / start date</label><input autocomplete="off" id="fStart" type="date" value="${fixed&&fixed.prepaid?fixed.prepaid.start:todayIso()}">
        <label for="fAccount">${esc(s.account)}</label><select id="fAccount"><option value="">${esc(s.noAccount)}</option>${accountOptions(fixed&&fixed.prepaid?fixed.prepaid.accountId:'cash')}</select>
      </div>
      <label for="fAmount" id="fAmountLabel">${fixed&&fixed.prepaid?'Total paid':'Amount'}</label><input autocomplete="off" id="fAmount" type="number" inputmode="numeric" min="1" required value="${fixed?(fixed.prepaid?(fixed.currency==='INR'&&fixed.originalAmount?fixed.originalAmount:fixed.prepaid.total):(fixed.currency==='INR'?fixed.originalAmount:fixed.amount)):''}">
      <p class="muted" id="fMonthlyHint"></p>
      <div class="row" style="margin-top:16px">
        <button class="btn secondary" type="button" id="fCancel">${esc(s.cancel)}</button>
        <button class="btn" type="submit">${esc(s.save)}</button>
      </div>
    </form>`);
  $('#fCancel').onclick=closeModal; bindConversion('fAmount','fCurrency');
  const syncPrepaid=()=>{ const pre=$('#fPayType').value==='prepaid';
    $('#fPrepaidFields').hidden=!pre;
    $('#fAmountLabel').textContent=pre?'Total paid':'Amount';
    const total=parseInt($('#fAmount').value,10)||0, months=parseInt($('#fMonths').value,10)||1;
    $('#fMonthlyHint').textContent=pre&&total?`Monthly cost Rs ${fmtRs(Math.ceil(toNpr(total,$('#fCurrency').value)/months))} · prepaid until ${fmtBs(addDays(addBsMonths($('#fStart').value||todayIso(),months),-1),state.settings.lang)}`:'';
  };
  ['fPayType','fMonths','fStart','fAmount','fCurrency'].forEach(id=>{ $('#'+id).onchange=syncPrepaid; $('#'+id).oninput=syncPrepaid; });
  syncPrepaid();
  document.querySelectorAll('[data-cat]').forEach(b=>b.onclick=()=>{ $('#fName').value=b.dataset.cat; $('#fAmount').focus({preventScroll:true}); });
  $('#fixedForm').onsubmit=e=>{
    e.preventDefault();
    const originalAmount=parseInt($('#fAmount').value,10); if(!originalAmount||originalAmount<=0) return;
    const currency=$('#fCurrency').value, totalNpr=toNpr(originalAmount,currency);
    const cycle=activeCycle();
    const isPrepaid=$('#fPayType').value==='prepaid';
    const months=isPrepaid?(parseInt($('#fMonths').value,10)||1):1;
    const amount=isPrepaid?Math.ceil(totalNpr/months):totalNpr;
    const prepaid=isPrepaid?{id:(fixed&&fixed.prepaid)?fixed.prepaid.id:uid(),total:totalNpr,months,
      start:$('#fStart').value||todayIso(),accountId:$('#fAccount').value||null}:null;
    if(fixed){ fixed.name=$('#fName').value.trim(); fixed.amount=amount; fixed.currency=currency; fixed.originalAmount=originalAmount; fixed.recurring=$('#fRecurring').checked; fixed.prepaid=prepaid; }
    else cycle.fixed.push({id:uid(),name:$('#fName').value.trim(),amount,currency,originalAmount,recurring:$('#fRecurring').checked,prepaid});
    saveState(); closeModal(); render(); toast(s.saved);
  };
}
function openEditCycleModal(){
  const s=t(), cycle=activeCycle();
  openModal(`<h2>${esc(s.editCycle)}</h2>
    <form id="cycleForm">
      <label for="cAmount">${esc(s.amountReceived)}</label><input autocomplete="off" id="cAmount" type="number" inputmode="numeric" min="0" value="${cycle.initial||''}">
      <label for="cSavings">Save first goal (Rs, optional)</label><input autocomplete="off" id="cSavings" type="number" inputmode="numeric" min="0" value="${cycle.savingsGoal||''}">
      <label for="cInitialAccount">Money received in</label><select id="cInitialAccount"><option value="">No account</option>${accountOptions(cycle.initialAccountId||'')}</select>
      <label for="cStart">${esc(s.startDate)}</label><input autocomplete="off" id="cStart" type="date" required value="${cycle.start}">
      <label for="cEnd">${esc(s.endDate)}</label><input autocomplete="off" id="cEnd" type="date" required value="${cycle.end}">
      <p id="cError" class="muted" role="alert"></p>
      <div class="row" style="margin-top:14px">
        <button class="btn secondary" type="button" id="cCancel">${esc(s.cancel)}</button>
        <button class="btn" type="submit">${esc(s.save)}</button>
      </div>
    </form>`);
  $('#cCancel').onclick=closeModal;
  $('#cycleForm').onsubmit=e=>{
    e.preventDefault();
    const initial=parseInt($('#cAmount').value,10)||0, savingsGoal=Math.max(0,parseInt($('#cSavings').value,10)||0), start=$('#cStart').value, end=$('#cEnd').value;
    if(initial<0){ $('#cError').textContent=s.invalidAmount; return; }
    if(diffDays(end,start)<0){ $('#cError').textContent=s.invalidDates; return; }
    Object.assign(cycle,{initial,savingsGoal,initialAccountId:initial>0?($('#cInitialAccount').value||null):null,expenseOnly:initial===0,start,end});
    saveState(); closeModal(); render(); toast(s.saved);
  };
}
let toastTimer=null;
function toast(msg, actionLabel, actionFn){
  const el=$('#toast');
  el.innerHTML=`<span>${esc(msg)}</span>${actionLabel?`<button type="button" id="toastBtn">${esc(actionLabel)}</button>`:''}`;
  el.hidden=false;
  if(actionLabel) $('#toastBtn').onclick=()=>{ el.hidden=true; actionFn&&actionFn(); };
  clearTimeout(toastTimer); toastTimer=setTimeout(()=>{ el.hidden=true; },2200);
}

// ---------- Init ----------
if(typeof document!=='undefined'){
  loadState();
  // No web-page long-press menu (copy/select) outside typing boxes.
  // Selective copy: user data + typing boxes are copyable; UI chrome
  // (tabs, buttons, headings, menus, empty space) is not, and never vibrates.
  const copyableSel='input,textarea,.kv,.event-item-main,.cat-head,.glass-tile b,.big-number';
  document.addEventListener('contextmenu',e=>{ if(!e.target.closest(copyableSel)) e.preventDefault(); });
  let lpTimer=0;
  document.addEventListener('touchstart',e=>{
    const ok=!!(e.target.closest && e.target.closest(copyableSel) && !e.target.closest('button'));
    try{ if(window.AndroidBridge&&AndroidBridge.setCopyable) AndroidBridge.setCopyable(ok); }catch(_){}
    clearTimeout(lpTimer);
    if(ok) lpTimer=setTimeout(()=>{ try{navigator.vibrate&&navigator.vibrate(25);}catch(_){} },450);
  },{passive:true});
  ['touchend','touchmove','touchcancel'].forEach(ev=>document.addEventListener(ev,()=>clearTimeout(lpTimer),{passive:true}));
  window.__aajaDownloadBackup=async ()=>download('aaja-kati-backup.json', JSON.stringify(await stateForBackup()), 'application/json');
  fetch('https://aaja-kati.pages.dev/update.json?t='+Date.now(),{cache:'no-store'}).then(r=>r.json()).then(u=>{ const cur=492; if(u.basic&&u.basic.code>cur) $('#gearBtn').classList.add('has-update'); }).catch(()=>{});
  const eyeBtn=$('#eyeBtn'); if(eyeBtn) eyeBtn.onclick=()=>{ state.settings.hideAmounts=!state.settings.hideAmounts; saveState(); applyPrivacyUi(); toast(state.settings.hideAmounts?'Amounts hidden':'Amounts visible'); };
  $('#gearBtn').onclick=()=>{view='settings';render();window.scrollTo(0,0);};
  // Swipe left/right to move between bottom tabs (Home -> List -> History -> Money -> Cycle).
  // The page follows the finger, then the next tab slides in, so it feels like a carousel.
  (()=>{ const tabs=['home','list','history','money','cycle'];
    let sx=0,sy=0,st=0,skip=false,dragging=false,raf=0,pendingCdx=0,ghost=null,dir=0,fromView=null,scrollY=0,busy=false,touchTarget=null;
    const app=$('#app');
    const jumpY=y=>window.scrollTo({top:y,left:0,behavior:'instant'});
    const setNav=v=>document.querySelectorAll('#bottomNav button').forEach(b=>b.classList.toggle('active',b.dataset.view===v));
    const setSwiping=on=>{ app.classList.toggle('swiping',on); document.body.classList.toggle('swiping',on); };
    const cleanup=()=>{ if(ghost){ghost.remove();ghost=null;} setSwiping(false); app.style.transition=''; app.style.transform=''; busy=false; };
    const unbind=()=>{ if(!touchTarget) return; touchTarget.removeEventListener('touchmove',onMove); touchTarget.removeEventListener('touchend',finish); touchTarget.removeEventListener('touchcancel',onCancel); touchTarget=null; };
    const setup=d=>{ dir=d; fromView=view; scrollY=window.scrollY;
      const next=tabs.indexOf(view)+dir; if(next<0||next>=tabs.length) return false;
      const rect=app.getBoundingClientRect();
      const topH=Math.ceil((document.querySelector('.topbar')?.getBoundingClientRect().bottom)||0);
      const wrap=document.createElement('div'); wrap.className='swipe-wrap swiping';
      wrap.style.cssText='position:fixed;top:'+topH+'px;left:0;right:0;bottom:0;overflow:hidden;z-index:5;pointer-events:none;background:var(--bg);transform:translate3d(0,0,0)';
      const inner=app.cloneNode(true); inner.removeAttribute('id'); inner.querySelectorAll('[id]').forEach(el=>el.removeAttribute('id')); inner.className='swipe-ghost swiping';
      inner.style.cssText='position:absolute;top:'+(rect.top-topH)+'px;left:'+rect.left+'px;width:'+rect.width+'px;margin:0;background:var(--bg)';
      wrap.appendChild(inner); document.body.appendChild(wrap); ghost=wrap;
      view=tabs[next]; render(); setNav(fromView); jumpY(0);
      setSwiping(true); app.style.transition='none';
      app.style.transform='translate3d('+(dir*window.innerWidth)+'px,0,0)';
      return true; };
    const onMove=e=>{ if(skip||busy) return; const t=e.touches[0];
      const dx=t.clientX-sx, dy=t.clientY-sy;
      if(!dragging){
        if(Math.abs(dy)>12 && Math.abs(dy)>Math.abs(dx)){ skip=true; unbind(); return; }
        if(Math.abs(dx)<10 || Math.abs(dx)<Math.abs(dy)*1.4) return;
        if(!setup(dx<0?1:-1)){ skip=true; unbind(); return; }
        dragging=true;
      }
      e.preventDefault(); pendingCdx=dir===1?Math.min(0,dx):Math.max(0,dx);
      if(!raf) raf=requestAnimationFrame(()=>{ raf=0; const w=window.innerWidth;
        if(ghost) ghost.style.transform='translate3d('+pendingCdx+'px,0,0)';
        app.style.transform='translate3d('+(dir*w+pendingCdx)+'px,0,0)'; });
    };
    const finish=e=>{ unbind(); if(skip||!dragging){ dragging=false; return; } dragging=false; busy=true; if(raf){cancelAnimationFrame(raf);raf=0;}
      const t=e.changedTouches[0], dx=t.clientX-sx, dy=t.clientY-sy, dt=Date.now()-st, w=window.innerWidth;
      const cdx=dir===1?Math.min(0,dx):Math.max(0,dx);
      const flick=Math.abs(cdx)>40 && dt<280;
      const commit=(Math.abs(cdx)>w*0.22||flick) && Math.abs(cdx)>=Math.abs(dy)*1.4;
      const eat=ev=>{ev.preventDefault();ev.stopPropagation();};
      document.addEventListener('click',eat,{capture:true,once:true});
      setTimeout(()=>document.removeEventListener('click',eat,true),350);
      const ease='transform .24s cubic-bezier(.22,1,.36,1)';
      if(ghost) ghost.style.transition=ease; app.style.transition=ease;
      if(commit){ setNav(view); if(ghost) ghost.style.transform='translate3d('+(-dir*w)+'px,0,0)';
        app.style.transform='translate3d(0,0,0)'; setTimeout(cleanup,260);
      } else { if(ghost) ghost.style.transform='translate3d(0,0,0)';
        app.style.transform='translate3d('+(dir*w)+'px,0,0)';
        setTimeout(()=>{ view=fromView; render(); setSwiping(false); app.style.transition=''; app.style.transform=''; jumpY(scrollY); if(ghost){ghost.remove();ghost=null;} busy=false; },260); }
    };
    const onCancel=e=>{ if(dragging) finish(e); else unbind(); };
    app.addEventListener('touchstart',e=>{ if(busy) return; if(ghost) cleanup(); unbind();
      const t=e.touches[0]; sx=t.clientX; sy=t.clientY; st=Date.now(); dragging=false;
      skip = e.touches.length!==1 || sx<24 || sx>window.innerWidth-24
        || document.body.classList.contains('modal-open') || !activeCycle() || !tabs.includes(view)
        || !!(e.target.closest && e.target.closest('input,select,textarea,[contenteditable],.shop-pantry,.modal'));
      if(!skip && e.target){ touchTarget=e.target;
        touchTarget.addEventListener('touchmove',onMove,{passive:false});
        touchTarget.addEventListener('touchend',finish,{passive:true});
        touchTarget.addEventListener('touchcancel',onCancel,{passive:true}); }
    },{passive:true});
  })();
  window.__aajaCloseModal=closeModal;
  $('#langBtn').onclick=()=>{ state.settings.lang = state.settings.lang==='ne'?'en':'ne'; saveState(); render(); };
  render();
  // Evening reminder: notify once when opened after reminder time with nothing logged.
  try{
    const cycle=activeCycle(), today=todayIso();
    const nowNpt=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kathmandu',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date());
    if(state.settings.reminder && cycle && 'Notification' in window && Notification.permission==='granted' &&
       nowNpt >= state.settings.reminderTime &&
       !cycle.entries.some(e=>e.kind==='daily'&&e.date===today) &&
       localStorage.getItem('aaja-kati-reminded')!==today){
      new Notification('Aaja Kati?', {body:t().reminderBanner, icon:'icons/icon-192.png'});
      localStorage.setItem('aaja-kati-reminded', today);
    }
  }catch(e){}
  if('serviceWorker' in navigator){
    navigator.serviceWorker.register('sw.js').catch(()=>{});
  }
}
if(typeof module!=='undefined' && module.exports){
  module.exports={serializeState,buildCsvExport,findDuplicateEntry,computeSplitShares,udharoNetByPerson,cycleComparison,lowStockHints,normalizeItemLabel,rectifySameItemEntries,healSplitItemCategories,healMisplacedEntries,ensureCycleForDate,compute,cycleSummary,carryFixedForNewCycle,newCyclePrefill,categoryStats,accountBalances,eventStats,monthlySeries,dailySeries,prepaidUntil,udharoOutstanding,searchTransactions,migrateState,parsePaymentMessage,parseChatExpenses,MEMBERS,FAMILY_PRESETS,pieSegments,sortedCategoriesByFrequency,groupSpendEntries,parseReceiptText,extractPdfText,makeStatementPdf,parseQuickShopLine,parseBulkShopLines,shoppingEstimateSummary,rateStatsForItem,shopDisplayRate,safeChipQty,sanitizeLockTimeoutSec,shouldRelockAfter,validateEncryptedPayload,guessAisle,subscriptionStatus,advanceSubscription,defaultAccounts,adToBs,bsToAd,endOfBsMonth,fmtBs,addDays,diffDays,BS_MONTHS,toNpr,INR_TO_NPR};
}
if(typeof document!=='undefined'){document.addEventListener('focusin',e=>{if(/INPUT|TEXTAREA|SELECT/.test(e.target.tagName))document.body.classList.add('kb-open')});document.addEventListener('focusout',()=>setTimeout(()=>document.body.classList.remove('kb-open'),150));}

if(typeof window!=='undefined')window.__aajaPurchased=()=>{ if(!state.shopping||!Array.isArray(state.shopping.items))return; state.shopping.items.forEach(i=>{if(!i.bought&&(i.inCart||i.remind)){i.bought=true;i.inCart=false;i.remind=false;}});saveState();render();};
