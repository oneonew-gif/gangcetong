/* 是/否字段的单一判断口径。

   问卷下发的是字符串 'yes'/'no'，但服务端早期把少数字段（exploreTalent）落盘成布尔
   true/false。规则层与待办模板必须对两种写法等价，否则「存盘后再算」与「用原始资料算」
   会得出不同的路线和待办；已存在的会话文件也要能继续正确判定。 */

export const isYes = (value) => value === 'yes' || value === true;

export const isNo = (value) => value === 'no' || value === false;

/* 落盘前归一：把布尔与字符串统一成 'yes' / 'no'，无法判定时返回 undefined（即不写该字段）。 */
export function normalizeYesNo(value) {
  if (isYes(value)) return 'yes';
  if (isNo(value)) return 'no';
  return undefined;
}
