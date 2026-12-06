import { createHash } from 'node:crypto';
/* 知乎开放平台接入：服务端调用「知乎搜索」API。
   文档：https://developer.zhihu.com/ （GET /api/v1/content/zhihu_search，Bearer 鉴权）
   Access Secret 只存在于服务端环境变量 ZHIHU_ACCESS_SECRET：不进前端、不进仓库、不进日志。
   检索词由政策和所选办理事项生成，姓名、证件号等个人字段不会进入请求。 */

const API_URL = 'https://developer.zhihu.com/api/v1/content/zhihu_search';
const TIMEOUT_MS = 8000;
/* 公共搜索结果按合理有效期缓存；key 只含检索词，不含任何个人数据，不共享个人化回答 */
const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const CACHE_MAX = 120;

const searchTerms = {
  gep: '香港 GEP 一般就业政策 雇主担保 工作签证',
  study: '香港大学 港校硕士 本科 学生签证 办理',
  asmtp: '香港专才签证 输入内地人才计划 办理',
  ttps: '香港高才通 申请',
  iang: 'IANG 毕业留港'
};

/* 办理要点主题：每个主题对应计划页的一类待办。
   检索词独立于政策主词，用于补充该事项的具体办理信息。 */
const topicTerms = {
  /* study 来港读书 */
  admission: '香港 硕士 申请 录取 offer 办理经验',
  coursecheck: '香港 院校 课程 本地评审 认可 核实 经验',
  sponsor: '香港 学生签证 保证人 院校 担保 经验',
  finance: '香港 学生签证 经济证明 存款证明 资金 经验',
  submit: '香港 学生签证 递交 进入许可 办理 经验',
  idcard: '香港 身份证 登记 预约 办理 经验',
  /* stay 毕业后留港 */
  date: '香港 IANG 毕业日期 毕业证明 学校 确认',
  degree: '香港 IANG 学位 课程资格 学校 核实',
  proof: '香港 IANG 学校 毕业证明 申请 领取',
  jobhunt: '香港 求职 offer 留港 就业 经验',
  /* work 来港工作 */
  employer: '香港 雇主 聘用 合同 薪酬 市场水平 经验',
  talentcheck: '香港 高才通 ABC类 资格 核对 经验',
  worksubmit: '香港 工作签证 递交 材料 雇主文件 经验',
  /* permit 港澳通行证 */
  permitapply: '往来港澳通行证 首次办理 出入境大厅 预约 流程',
  endorsement: '港澳通行证 签注 续签 自助机 办理 流程'
};

export const TOPIC_KEYS = Object.keys(topicTerms);

export function buildQuery(policy) {
  return (searchTerms[policy.id] || policy.short || policy.name) + ' 经验';
}

/* 每个主题对应的语境判断：句子是否真的在谈这件事。 */
const topicPatterns = {
  admission: /[录錄]取|offer|[入入][学學][通通]知|[申申][请請][费費]|网申|[網網][申申]|[申申][请請][季季]/i,
  coursecheck: /[课課]程(?:[认認]可|[评評][审審]|[资資]格|[查查][询詢]|名[称稱]|性[质質])|本地[评評][审審]|[认認]可(?:院校|[课課]程|名[单單])|HKQR|[资資][历歷]架构|[资資][歷历]架構|[学學][历歷][认認][证證]|教学点|教學點|[联聯]合[办辦][学學]/,
  sponsor: /保[证證]人|担保人|擔保人|[院院]校[担擔]保|受养人|受養人|sponsor/i,
  finance: /[经經][济濟][证證]明|存款[证證]明|[资資]金[证證]明|[冻凍][结結]|[财財]力[证證]明|[银銀]行流水|[学學][费費].{0,6}生活[费費]/,
  submit: /[递遞]交(?:[申申][请請]|材料|[资資]料)|[网網][上上][申申][请請]|e-?Visa|[进進]入[许許]可|ID\s?995|[审審][批批][周周]期|[补補]件/i,
  idcard: /香港身[份份][证證]|HKID|身[份份][证證](?:登[记記]|[预預][约約]|[领領]取|[申申][请請])|人事登[记記]/,
  date: /(?:[毕畢][业業]|[颁頒]授|[签簽][发發]|[证證]明|[证證][书書]).{0,14}(?:日期|日子|[时時][间間])|日期.{0,14}(?:[毕畢][业業]|[证證][书書])|六个?月|六個月/,
  /* degree 必须落在「资格判定」语境里：只提到“学历/学位”二字的泛泛介绍不算。 */
  degree: /(?:[学學][历歷]|[学學]位|[课課]程)(?:[认認]可|[评評][审審]|[层層]次|要求|[资資]格)|[认認]可(?:院校|[课課]程|[学學][历歷])|[资資][历歷]架构|[资資][歷历]架構|本地[评評][审審]|HKQR/,
  proof: /[毕畢][业業][证證]|[毕畢][业業]信|学位证|學位證|成[绩績][单單]|completion letter/i,
  jobhunt: /求[职職]|面[试試]|投[递遞]|[拿拿]到\s?offer|[入入][职職]|[岗崗]位|[招招][聘聘]/i,
  employer: /雇主|[聘聘]用|[劳勞][动動]合同|[雇僱]佣合同|薪[酬资資]|市[场場]水平|[招招][聘聘][广廣]告|合[约約][期期]/,
  talentcheck: /高才通|高端人才通行|TTPS|合[资資]格大[学學]|百[强強]名校/i,
  permitapply: /(?:往来|往來)?港澳通行[证證]|出入境(?:大[厅廳]|窗口|管理|受理)|照片回[执執]|[数數][码碼][相相]片[质質][检檢]/,
  endorsement: /[签簽][注註]|[续續][签簽]|自助[机機]|[团團][队隊][签簽]|逗留\s?D|[换換][发發][证證]/,
  worksubmit: /[雇僱]主文件|商[业業][登登][记記]|公司[资資]料|ID\s?990|[无無]犯罪|公[证證][翻翻][译譯]/i
};

/* 引流话术：整条命中即不取要点，宁可空状态 */
const PROMO_TEXT = /咨询服务|咨詢服務|咨询顾问|咨詢顧問|关注私信|關注私信|移民顾问|移民顧問|添加微信|加微信|欢迎咨询|歡迎諮詢|私信我|扫码|掃碼|联系我们|聯繫我們|免费咨询|免費諮詢|免费评估|免費評估|顾问微信|顧問微信|来联系|來聯繫|↓↓↓|全程服务|全程服務|老师都会|老師都會|包办|包辦|领取.{0,6}模板|領取.{0,6}模板/;
/* 机构自荐、签约案例、招徕：不作为办理要点 */
const ORG_SENTENCE = /(?:集团|集團|公司|机构|機構|顾问|顧問|出国|出國|留学|留學|移民|国际|國際|律所|中介|教育)(?:可以|会|會|帮|幫|替|为您|為您|做|提供|全程|推荐|推薦)|我们团队|我們團隊|本机构|本機構|找某宝|找中介|[签簽][约約]|恭喜[这這]位|成功[拿拿]下|我[司司]|本[公公]司|[欢歡]迎|[咨諮][询詢]我|[扫掃][码碼]/;
/* 标题党与空泛表达，没有可执行内容 */
const VAGUE_SENTENCE = /别慌|別慌|建议收藏|建議收藏|转发|轉發|一文讲清|一文講清|看完就懂|超全|保姆级|保姆級|避坑指南|手把手|干货|乾貨|必看|速看/;
/* 纯资格结论（谁有资格），属于政策判定，不是办理要点 */
const ELIGIBILITY_ONLY = /^(?:[申申][请請]人|学生|學生)?\s*(?:凡|只要|符合|具备|具備)[^。]{0,50}(?:即可|均可|都可)[^。]{0,20}$/;
/* 残句：以指代或连接词开头，脱离上文无法执行 */
const FRAGMENT_SENTENCE = /^(?:这样|這樣|因此|所以|但是|不过|不過|另外|其次|然后|然後|还要|還要|也要|同时|同時|并且|並且|比如|例如|以及|而且|否则|否則|如上|同上|具体|具體)/;
/* 必须自带办理对象：材料、证件、表格或名单，确保独立可读 */
const KEYPOINT_OBJECT = /[证證]明|[证證][书書]|[材材]料|[文文]件|[表表][格格]|ID\s?99\d|通行[证證]|[签簽][注註]|[签簽][证證]|身[份份][证證]|成[绩績][单單]|offer|[录錄]取|回[执執]|[照照]片|[名名][单單]|合同|[聘聘][书書]|[报報][告告]|[账賬][户戶]|[存存][款款]/i;
/* 可执行动作 */
const KEYPOINT_ACTION = /[递遞]交|提交|[申申][请請]|[预預][约約]|[办辦][理理]|[登登][记記]|[领領]取|[出出]具|[开開]具|[上上][传傳]|[打打]印|[刷刷][证證]|[填填][写寫]|[缴繳][纳納]|[准準][备備]|[核核][对對]|[确確][认認]|[下下][载載]|[邮郵][寄寄]|[盖蓋][章章]|[公公][证證]|[翻翻][译譯]|[换換][发發]/;
/* 可核验要素：金额、时限、尺寸、表格号、官方渠道 */
const KEYPOINT_VERIFIABLE = /\d+\s*(?:港[币幣]|元|hkd|万|萬)|\d+\s*[—\-~至]?\s*\d*\s*个?工作日|\d+\s*(?:天|周|週|个月|個月|年)|\d+\s*[×x]\s*\d+\s*mm|\d+\s*次|ID\s?99\d|e-?Visa|入境[事事]?[务務]?[处處]|教育部留[学學][服服][务務]中心|出入境|[自自]助[机機]|官[网網]/i;
/* 第一人称叙述与可核验量值，用于排序加权 */
const EVIDENCE_FIRST = /我(?:当时|當時|本人|自己|后来|後來|最后|最後|先|向|给|給|去|把|在|请|請|发|發|联|聯|递|遞|提交|拿到|收到|申请|申請|核对|核對|预约|預約)|我的(?:毕业|畢業|学校|學校|课程|課程|材料|签证|簽證)/;
const EVIDENCE_CONCRETE = /\d+\s*(?:港[币幣]|元|hkd)|\d+\s*[—\-~至]?\s*\d*\s*个?工作日|\d+\s*(?:天|周|週|个月|個月)/i;

function matchesPolicy(policyId, title, excerpt) {
  const text = title + ' ' + excerpt;
  if (policyId === 'gep') return /一般就[业業]政策|\bGEP\b/i.test(text) ||
    (/(香港|赴港|在港)/.test(text) && /工作[签簽]|雇主[担擔]保/.test(text) && !/专才|專才|高才|IANG/i.test(text));
  if (policyId === 'study') return !/港宝|港寶|幼稚园|幼稚園|小[学學]|中一|高中|初中|中[学學]插班|低[龄齡]留[学學]/.test(title) &&
    /港校|港大|港中|香港|赴港|留港/.test(text) && /大[学學]|本科|[硕碩]士|研究生|[博副學学]士|[专專]上/.test(text);
  if (policyId === 'asmtp') return /[专專]才|ASMTP|[输輸]入[內内]地人才/i.test(text);
  if (policyId === 'ttps') return /高才通|高端人才通行|TTPS/i.test(text);
  if (policyId === 'iang') return /IANG|非本地[毕畢][业業]生|[毕畢][业業]留港/i.test(text);
  return true;
}

/* 抽取「办理要点」：收纳攻略体中可执行、可核验的办理信息，保留原句不改写。
   判定窗口为相邻句（主题词可落在下一句），但动作与可核验要素必须在本句，
   并要求句子自带办理对象，确保脱离上下文仍然可读。
   引流话术、机构自荐、标题党、纯资格结论与残句一律排除；
   取不到合格句子就返回空——宁可不显示，也不给似是而非的内容。 */
function evidenceFor(excerpt, title, topic) {
  if (!topicPatterns[topic]) return '';
  if (PROMO_TEXT.test(title + excerpt)) return '';
  const sentences = (excerpt.match(/[^。！？!?；;\n]+[。！；;]|[^。！？!?；;\n]+$/g) || [])
    .map((sentence) => sentence.trim()).filter(Boolean);
  for (let i = 0; i < sentences.length; i++) {
    const sentence = sentences[i];
    const next = i + 1 < sentences.length ? sentences[i + 1] : '';
    if (sentence.length < 18 || sentence.length > 150) continue;
    /* 证件类主题要求本句直接点名该证件，避免借下一句命中后
       把学生签材料清单当成通行证办理要点。 */
    const scope = (topic === 'permitapply' || topic === 'endorsement' || topic === 'idcard') ? sentence : sentence + next;
    if (!topicPatterns[topic].test(scope)) continue;
    if (FRAGMENT_SENTENCE.test(sentence)) continue;
    if (ORG_SENTENCE.test(sentence) || VAGUE_SENTENCE.test(sentence) || ELIGIBILITY_ONLY.test(sentence)) continue;
    if (!KEYPOINT_OBJECT.test(sentence)) continue;
    if (!KEYPOINT_ACTION.test(sentence)) continue;
    if (!KEYPOINT_VERIFIABLE.test(sentence)) continue;
    return sentence;
  }
  return '';
}

function zhihuError(code, message) {
  return Object.assign(new Error(message), { code });
}

/* 按官方响应结构映射，作者、日期仅在接口实际返回时保留；不编造任何字段 */
function mapItems(items) {
  const results = [];
  for (const item of Array.isArray(items) ? items : []) {
    if (!item || typeof item !== 'object') continue;
    const title = String(item.Title || '').trim();
    let url;
    try { url = new URL(item.Url); } catch { continue; }
    if (!title || url.protocol !== 'https:' || !/(^|\.)zhihu\.com$/i.test(url.hostname)) continue;
    const excerpt = String(item.ContentText || '').trim();
    const id = item.ContentID ? String(item.ContentType || '') + ':' + item.ContentID : url.origin + url.pathname;
    const tags = [];
    if (/毕业证|畢業證|毕业信/.test(title + excerpt)) tags.push('毕业证明');
    if (/日期/.test(title + excerpt)) tags.push('日期核对');
    if (/补件|補件/.test(title + excerpt)) tags.push('补件');
    if (topicPatterns.degree.test(title)) tags.push('学历资格');
    const evidence = {};
    for (const topic of Object.keys(topicPatterns)) {
      const sentence = evidenceFor(excerpt, title, topic);
      if (sentence) evidence[topic] = sentence;
    }
    const timestamp = new Date(Number(item.EditTime) * 1000);
    const date = Number(item.EditTime) > 0 && Number.isFinite(timestamp.getTime()) ? timestamp.toISOString().slice(0, 10) : '';
    results.push({ id, title, excerpt, url: url.href, author: String(item.AuthorName || '').trim(), date, tags, evidence });
  }
  return results;
}

async function callZhihuSearch(query) {
  const secret = process.env.ZHIHU_ACCESS_SECRET;
  if (!secret) throw zhihuError('not_configured', '知乎接入未配置');
  let response;
  try {
    response = await fetch(`${API_URL}?Query=${encodeURIComponent(query)}&Count=10`, {
      headers: {
        Authorization: `Bearer ${secret}`,
        'X-Request-Timestamp': String(Math.floor(Date.now() / 1000)),
        'Content-Type': 'application/json'
      },
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
  } catch (error) {
    if (error?.name === 'TimeoutError' || error?.name === 'AbortError') throw zhihuError('timeout', '知乎搜索超时');
    throw zhihuError('network', '知乎搜索暂时不可用');
  }
  let body = null;
  try { body = await response.json(); } catch { /* 非 JSON 响应按服务错误处理 */ }
  if (response.status === 401 || response.status === 403) throw zhihuError('zhihu_auth', '知乎鉴权失败');
  const code = body?.Code;
  if (!response.ok || code === undefined || code === null) throw zhihuError('zhihu_error', '知乎搜索服务异常');
  if (Number(code) !== 0) {
    if (Number(code) === 20001) throw zhihuError('zhihu_auth', '知乎鉴权失败');
    if (Number(code) === 30001) throw zhihuError('zhihu_rate_limited', '知乎搜索频率受限');
    throw zhihuError('zhihu_error', '知乎搜索服务异常');
  }
  return mapItems(body?.Data?.Items);
}

const cache = new Map();
const inflight = new Map();

async function searchQuery(query) {
  const hit = cache.get(query);
  if (hit && Date.now() - hit.ts < CACHE_TTL_MS) return { query, results: hit.data, cached: true };
  let pending = inflight.get(query);
  if (!pending) {
    pending = callZhihuSearch(query)
      .then((data) => {
        cache.set(query, { ts: Date.now(), data });
        if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
        return data;
      })
      .finally(() => inflight.delete(query));
    inflight.set(query, pending);
  }
  return { query, results: await pending, cached: false };
}

const snapshots = new Map();

/* 知乎搜索对并发有频率限制：计划页一次会带多个办理要点主题，
   并发打满会让部分批次返回 30001 而整批丢失。这里串行执行并在限频时退避重试一次。 */
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function searchQueriesSequential(queries) {
  const settled = [];
  for (let i = 0; i < queries.length; i++) {
    if (i > 0) await wait(250);
    try {
      settled.push({ status: 'fulfilled', value: await searchQuery(queries[i]) });
    } catch (error) {
      if (error?.code === 'zhihu_rate_limited') {
        await wait(1200);
        try {
          settled.push({ status: 'fulfilled', value: await searchQuery(queries[i]) });
          continue;
        } catch (retryError) {
          settled.push({ status: 'rejected', reason: retryError });
          continue;
        }
      }
      settled.push({ status: 'rejected', reason: error });
    }
  }
  return settled;
}

export function readExperienceSnapshot(policyId, id) {
  const entry = snapshots.get(id);
  if (entry && entry.policyId === policyId && Date.now() - entry.ts < CACHE_TTL_MS) return entry.results;
  return null;
}

/* 机构号特征：按作者名与标题判断，用于降权而非排除。
   候选池本来就不大（GEP 8 条、STUDY 5 条），直接剔除会让列表更空；
   机构整理稿里也有可用内容，这里只让亲历内容优先呈现。 */
const ORG_AUTHOR = /集团|集團|公司|机构|機構|顾问|顧問|咨询|諮詢|咨詢|出国|出國|留学|留學|移民|国际|國際|律所|教育|择校|擇校|直通车|直通車|申请|申請|说香港|說香港|海外|签证|簽證|身份|续签|續簽|港校|入境|服务|服務|规划|規劃/;
const PROMO_TITLE = /口碑靠谱|口碑靠譜|手把手|保姆级|保姆級|推荐机构|推薦機構|机构推荐|機構推薦|服务机构|服務機構|专业办理|專業辦理|免费|免費/;

/* 排序分：亲历证据最重，其次第一人称与可核验量值；机构与推广特征降权。
   只改变呈现顺序，不改变召回集合。 */
function rankScore(item) {
  let score = 0;
  const evidenceCount = Object.keys(item.evidence || {}).length;
  score += evidenceCount * 6;
  if (EVIDENCE_FIRST.test(item.excerpt)) score += 3;
  if (EVIDENCE_CONCRETE.test(item.excerpt)) score += 2;
  if (ORG_AUTHOR.test(item.author || '')) score -= 3;
  if (PROMO_TITLE.test(item.title || '')) score -= 2;
  if (PROMO_TEXT.test(item.excerpt || '')) score -= 2;
  return score;
}

export async function searchExperiences(policy, _profile = {}, topics = []) {
  const query = buildQuery(policy);
  /* 办理要点主题对所有政策生效：计划页按待办事项请求对应主题，
     主题检索结果与政策主词结果合并去重后统一排序。 */
  const selected = Object.keys(topicTerms).filter(key => topics.includes(key));
  const queries = [query, ...selected.map(key => topicTerms[key])];
  const batches = await searchQueriesSequential(queries);
  /* 保留每批对应的主题键：queries[0] 是政策主词，其后与 selected 一一对应。
     不能先 filter 再按下标取主题——失败批次会让下标错位，导致主题张冠李戴。 */
  const labelled = batches
    .map((batch, i) => ({ batch, topicKey: i === 0 ? null : selected[i - 1] }))
    .filter((entry) => entry.batch.status === 'fulfilled')
    .map((entry) => ({ value: entry.batch.value, topicKey: entry.topicKey }));
  if (!labelled.length) throw batches[0].reason;
  const successful = labelled.map((entry) => entry.value);
  const unique = new Map();
  for (const { value, topicKey } of labelled) {
    /* 政策主词批必须符合该政策；办理要点主题批的内容是事项本身
       （如通行证、身份证登记），不受政策词限制，但必须抽出该主题的要点才保留。 */
    for (const item of value.results) {
      if (unique.has(item.id)) continue;
      if (topicKey ? Boolean(item.evidence?.[topicKey]) : matchesPolicy(policy.id, item.title, item.excerpt)) {
        unique.set(item.id, item);
      }
    }
  }
  /* 稳定排序：同分保持知乎返回的相对次序，避免同一检索词两次结果顺序抖动 */
  const all = [...unique.values()]
    .map((item, index) => ({ item, index, score: rankScore(item) }))
    .sort((a, b) => (b.score - a.score) || (a.index - b.index))
    .map((entry) => entry.item);
  /* 先给每个请求的主题留出名额，再用通用结果补齐。
     计划页一次请求多个事项时，靠后的主题很容易被前面主题的入选项挤掉，
     因此逐主题各取 2 条并全部保留，不受后面的长度截断影响。 */
  const featured = [];
  for (const key of selected) {
    for (const item of all.filter((entry) => entry.evidence[key]).slice(0, 2)) {
      if (!featured.includes(item)) featured.push(item);
    }
  }
  const limit = Math.max(10, featured.length + 6);
  const results = [...new Set([...featured, ...all])].slice(0, limit);
  const snapshotId = createHash('sha256').update(JSON.stringify([policy.id, results])).digest('hex');
  snapshots.set(snapshotId, { policyId: policy.id, ts: Date.now(), results });
  if (snapshots.size > CACHE_MAX) snapshots.delete(snapshots.keys().next().value);
  return { query, results, snapshotId, partial: successful.length < batches.length, cached: successful.every(batch => batch.cached) };
}

export function clearExperiencesCache() { cache.clear(); inflight.clear(); snapshots.clear(); }
