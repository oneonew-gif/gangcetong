export const TOUR_ROOT = '/tour';

export const TOUR_PROFILE = {
  goals: ['study'],
  location: 'mainland', residency: 'mainland', nationality: 'CN', hkStatus: 'none',
  permitHeld: 'yes', permitEndorsement: 'yes',
  admissionOffer: 'yes', eligibleCourse: 'yes', sponsor: 'yes', financialProof: 'unknown'
};

export const TOUR_DESCRIPTION = '我在内地，已经获得香港院校录取，正在确认经济证明。';

export const TOUR_ANSWERS = {
  '拿到香港院校录取后，我该先做什么？': '先在政策详情逐项核对条件，再把待准备的事项加入「我的计划」。例如，这份示例还有经济证明待核对，可以先查看院校和入境处要求，再准备相关文件。',
  '收到补件邮件后，怎么加进计划？': '在「邮件更新」展开补件提示，核对原文里的材料名称和截止日期。需要时点「编辑」，核对后点「确认并加入」，事项就会出现在准备清单里。'
};

export const TOUR_STEPS = [
  { id: 'quiz', path: '/quiz', title: '政策匹配', description: '根据你的情况，看看有哪些来港路线值得考虑。', instruction: '打开第 1 关，查看已选目标，再继续核对个人情况。' },
  { id: 'detail', path: '/detail', title: '政策详情', description: '查看已满足项与待补齐项，参考知乎网友真实落地经验，指引你按官方要求核验。' },
  { id: 'plan', path: '/plan', title: '我的计划', description: '把要办的事项和截止日期放到一张清单里。', instruction: '试着新建任务并设截止日期，再给任务添加一条注释。' },
  { id: 'mail', path: '/mail', title: '邮件更新', description: '自动读取 Outlook 相关邮件与通知，帮你提炼出需要确认的事项，避免重要消息遗漏。', instruction: '展开「补交住址证明」，核对邮件原文，再点「确认并加入」。' },
  { id: 'guides', path: '/guides', title: 'AI 助手与指南', description: '看不懂政策可以提问，要准备材料时可以查指南。', instruction: '试问 AI 助手，或下滑查看指南里的学生签证材料。' }
];

export function isTourPath(path = globalThis.location?.pathname || '') {
  return path === TOUR_ROOT || path.startsWith(`${TOUR_ROOT}/`);
}

export function tourStorageKey(key, tour = isTourPath()) {
  return tour ? `gct.tour.${key}` : key;
}

export function tourPath(path) {
  return path === '/' ? TOUR_ROOT : `${TOUR_ROOT}${path}`;
}
