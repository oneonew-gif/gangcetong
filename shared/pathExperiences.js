/* 关键词与可直接打开的公开来源，同时供接口和抽屉离线兜底使用。 */
export const pathExperienceCatalog = {
  study: {
    keywords: ['录取确认', '学生签证', '经济证明', '院校递交', 'D 签'],
    source: {
      id: 'study-prepare-school-submission',
      title: '入境事务处 · 来港就读入境指南',
      sourceUrl: 'https://www.immd.gov.hk/hks/forms/forms/id-c-996.html',
      sourceKind: '官方办理指引',
      keywords: ['材料清单', '院校递交', '学生签证']
    }
  },
  iang: {
    keywords: ['毕业证明', '毕业日期', 'IANG 申请', '香港就业', '电子签证'],
    source: {
      id: 'iang-apply-dependent-supplement',
      title: 'IANG 与受养人申请：补件后如何跟进状态？',
      sourceUrl: 'https://bbs.gter.net/thread-1926217-1-1.html',
      keywords: ['IANG 申请', '补件', '受养人']
    }
  },
  gep: {
    keywords: ['香港聘用', '雇佣合约', '雇主文件', '网上递交', '电子签证'],
    source: {
      id: 'gep-apply-official-path',
      title: '入境事务处 · 一般就业政策办理指引',
      sourceUrl: 'https://www.immd.gov.hk/hks/services/visas/GEP.html',
      sourceKind: '官方办理指引',
      keywords: ['香港聘用', '雇佣合约', '网上递交']
    }
  },
  asmtp: {
    keywords: ['香港聘用', '雇主递交', '档案编号', '补件', '电子签证'],
    source: {
      id: 'asmtp-apply-first-time-process',
      title: '首次办理输入内地人才计划，怎样跟进递交后的进度？',
      sourceUrl: 'https://bbs.gter.net/thread-2089940-1-1.html',
      keywords: ['雇主递交', '档案编号', '补件']
    }
  },
  ttps: {
    keywords: ['高才通', '赴港求职', '学历资格', '收入证明', '网上申请'],
    source: {
      id: 'ttps-job-search-new-graduate',
      title: '持高才通赴港后，怎样把求职选择落到具体岗位？',
      sourceUrl: 'https://apnews.com/article/hong-kong-china-chinese-talent-influx-213cca4918b7210d7669ee66fa85c7bd',
      keywords: ['高才通', '赴港求职', '工作选择']
    }
  }
};

export function getPathExperienceCatalog(policyId) {
  return Object.prototype.hasOwnProperty.call(pathExperienceCatalog, policyId)
    ? pathExperienceCatalog[policyId] : { keywords: [], source: null };
}

function cleanKeywords(values, max) {
  if (!Array.isArray(values)) return [];
  const labels = values.filter(value => typeof value === 'string').map(value => value.trim()).filter(Boolean);
  return [...new Set(labels)].slice(0, max);
}

const compactText = value => value.toLowerCase().replace(/\s+/g, '');

function sourceCards(items, policyKeywords) {
  const cards = [];
  const seen = new Set();
  for (const item of Array.isArray(items) ? items : []) {
    const title = typeof item?.title === 'string' ? item.title.trim() : '';
    const href = item?.url || item?.sourceUrl;
    if (!title || typeof href !== 'string' || item.isSample === true) continue;
    let url;
    try { url = new URL(href); } catch { continue; }
    if (url.protocol !== 'https:' || seen.has(url.href)) continue;

    const content = compactText(title + ' ' + (typeof item.excerpt === 'string' ? item.excerpt : ''));
    const matchedKeywords = policyKeywords.filter(keyword => content.includes(compactText(keyword)));
    const keywords = cleanKeywords(item.keywords ?? item.tags, 3);
    const card = { id: item.id, title, url: url.href, keywords: cleanKeywords([...keywords, ...matchedKeywords], 3) };
    if (typeof item.sourceKind === 'string') card.sourceKind = item.sourceKind;
    cards.push(card);
    seen.add(url.href);
    if (cards.length === 3) break;
  }
  return cards;
}

/* 旧接口把知乎原帖放在 zhihu.results，新接口直接返回 sources。 */
export function resolvePathExperienceDisplay(policyId, data) {
  const catalog = getPathExperienceCatalog(policyId);
  const returnedKeywords = cleanKeywords(data?.keywords, 5);
  const keywords = returnedKeywords.length ? returnedKeywords : catalog.keywords;
  const legacyExperiences = Array.isArray(data?.experiences)
    ? data.experiences.filter(item => item?.policyId === policyId) : [];
  const sourceLists = [
    data?.sources,
    data?.zhihu?.available === false ? null : data?.zhihu?.results,
    legacyExperiences,
    [catalog.source]
  ];
  for (const list of sourceLists) {
    const sources = sourceCards(list, keywords);
    if (sources.length) return { keywords, sources };
  }
  return { keywords, sources: [] };
}
