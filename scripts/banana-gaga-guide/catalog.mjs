// Player-facing copy and skill catalog aligned with origin/main (4bc60dc).
export const revisions = {
  baseline: '4bc60dcfe06c7ae482ff53566198bc117484c857',
  branch: 'main'
};

const entry = (character, id, name, category, p1, p2, description, scenario, seconds, extra = {}) => ({
  id: character + '.' + id,
  character,
  name,
  category,
  p1,
  p2,
  description,
  scenario,
  seconds,
  ...extra
});

export const skills = [
  // ================= 香蕉猫 (banana) =================
  entry('banana', 'combo', '四连爪击', '普攻', '连续按 J，最多四段', '连续按小键盘 1，最多四段',
    '左爪挠挠→右爪挠挠→蕉头顶撞→嚎啕震开。前两段命中后可取消接向上挑击或冲刺，第四段大范围震退身边敌人。',
    'combo', 3.6, {
      actionIds: ['banana-left-scratch', 'banana-right-scratch', 'banana-headbutt', 'banana-cry-burst'],
      command: { key: 'A', repeat: 4 },
      tips: ['前两段可取消接 W＋J 挑空或 L 冲刺追击。']
    }),
  entry('banana', 'lift', '向上挑击', '方向变招', '地面 W＋J', '地面 ↑＋小键盘 1',
    '向上挥爪挑飞身前敌人，命中后可取消接跳跃或冲刺继续空中追击。',
    'lift', 2.8, {
      actionIds: ['banana-tip-rise'],
      command: { key: 'A', direction: 'up', posture: 'ground' },
      tips: ['地面命中后按跳跃可快速升空追击。']
    }),
  entry('banana', 'slide', '泪滑破防', '方向变招', '地面 S＋J', '地面 ↓＋小键盘 1',
    '低身向前滑铲突进，自带破防判定；命中持续防御或冲刺闪避中的敌人可直接破防并造成正常伤害。',
    'slide', 3.0, {
      actionIds: ['banana-tear-slide'],
      command: { key: 'A', direction: 'down', posture: 'ground' },
      tips: ['起手较明显，但能直接瓦解正面格挡。']
    }),
  entry('banana', 'air', '空中爪击', '普攻', '空中按 J', '空中按小键盘 1',
    '在空中挥爪攻击身前对手，保留一定的空中横移控制。',
    'air', 2.8, {
      actionIds: ['banana-air-claw'],
      command: { key: 'A', posture: 'air' }
    }),
  entry('banana', 'pressure', '高压眼泪', '进攻技', '地面按住 U（消耗眼泪）', '地面按住小键盘 4（消耗眼泪）',
    '向前喷射高压水柱，按住期间可持续喷射并使命中敌人减速，松开或眼泪耗尽时收招。',
    'pressure', 3.6, {
      actionIds: ['banana-high-pressure-tears'],
      command: { key: 'B', posture: 'ground', hold: true },
      cost: '16 眼泪起喷（按住持续消耗）',
      tips: ['按住持续输出时会随时间分段命中并减速目标。']
    }),
  entry('banana', 'air-tear', '空中水球', '进攻技', '空中按 U（消耗 10 眼泪）', '空中按小键盘 4（消耗 10 眼泪）',
    '在空中向前下方抛出一枚泪水球，命中对手或落地时发生范围溅射爆炸。',
    'air-tear', 3.0, {
      actionIds: ['banana-air-tear'],
      command: { key: 'B', posture: 'air' },
      cost: '10 眼泪'
    }),
  entry('banana', 'air-pressure', '空中高压眼泪', '方向变招', '空中按住 S＋U（消耗眼泪）', '空中按住 ↓＋小键盘 4（消耗眼泪）',
    '在空中向下修饰并持续按住进攻技，于半空向前喷射高压眼泪水柱。',
    'air-pressure', 3.4, {
      actionIds: ['banana-air-pressure'],
      command: { key: 'B', direction: 'down', posture: 'air', hold: true },
      cost: '16 眼泪起喷（按住持续消耗）'
    }),
  entry('banana', 'uppercut', '哭哭升龙', '方向变招', 'W＋U；地面、空中均可', '↑＋小键盘 4；地面、空中均可',
    '向上冲起一道高耸泪柱，击飞上方和空中近身对手。',
    'uppercut', 3.0, {
      actionIds: ['banana-cry-uppercut'],
      command: { key: 'B', direction: 'up' },
      cost: '35 眼泪'
    }),
  entry('banana', 'burst', '回身泪爆', '方向变招', '地面 S＋U（消耗 25 眼泪）', '地面 ↓＋小键盘 4（消耗 25 眼泪）',
    '以自身为中心瞬间引爆一圈近身泪波，击退前后靠近的敌人。',
    'burst', 2.8, {
      actionIds: ['banana-close-burst'],
      command: { key: 'B', direction: 'down', posture: 'ground' },
      cost: '25 眼泪'
    }),
  entry('banana', 'cry', '哭泣回泪', '特色技', '按住 I；地面、空中均可', '按住小键盘 5；地面、空中均可',
    '按住持续哭泣快速恢复眼泪值，并每 10 帧缓慢积攒 3 点大招能量；哭泣途中可直接按键衔接“泪海滔天”。',
    'cry', 3.2, {
      actionIds: ['banana-cry-recharge'],
      command: { key: 'C', hold: true },
      tips: ['松开后立即收招；哭泣中按 W＋I 可直接取消释放泪海。']
    }),
  entry('banana', 'wave', '泪海滔天', '方向变招', '地面 W＋I（消耗 30 眼泪）', '地面 ↑＋小键盘 5（消耗 30 眼泪）',
    '召唤巨型泪浪向前推进，命中造成高额伤害、击飞倒地并大额削减防御（2 秒冷却）。',
    'wave', 3.4, {
      actionIds: ['banana-tilting-tear-sea'],
      command: { key: 'C', direction: 'up', posture: 'ground' },
      cost: '30 眼泪（2 秒冷却）',
      tips: ['也可在哭泣回泪过程中直接取消释放。']
    }),
  entry('banana', 'jo-awaken', 'JO化觉醒', '大招', '三格气时地面按 O', '三格气时地面按小键盘 6',
    '特写演出期间战场时停，随后震开身边敌人并进入 14 秒（840 帧）JO 化觉醒形态，全面替换普攻与技能并解锁“世界·时间停止”。',
    'jo-awaken', 4.2, {
      actionIds: ['banana-jo-awaken'],
      command: { key: 'ULT', posture: 'ground' },
      cost: '三格气',
      tips: ['觉醒持续 14 秒，期间不消耗眼泪即可使用替身技能。']
    }),
  entry('banana', 'jo-combo', 'JO 五连欧拉', '觉醒普攻', 'JO 形态下连续按 J，最多五段', 'JO 形态下连续按小键盘 1，最多五段',
    'JO直拳→JO重摆拳→JO飞扑（需命中才可续段）→JO上钩拳→白金欧拉。末段高速连打后一记重拳击飞倒地；前四段命中均可取消接特色技。',
    'jo-combo', 4.8, {
      actionIds: ['banana-jo-jab', 'banana-jo-cross', 'banana-jo-pounce', 'banana-jo-uppercut', 'banana-jo-ora'],
      command: { key: 'A', repeat: 5, form: 'jo' },
      tips: ['前两段可取消接白金升龙拳；第 3 段飞扑可穿身。']
    }),
  entry('banana', 'jo-lift', '白金升龙拳', '觉醒方向变招', 'JO 形态下地面 W＋J', 'JO 形态下地面 ↑＋小键盘 1',
    '替身协同腾空打出一记强力升龙拳，命中后可取消接跳跃、普攻或特色技。',
    'jo-lift', 3.2, {
      actionIds: ['banana-jo-lift'],
      command: { key: 'A', direction: 'up', posture: 'ground', form: 'jo' }
    }),
  entry('banana', 'jo-slide', '重拳破甲', '觉醒方向变招', 'JO 形态下地面 S＋J', 'JO 形态下地面 ↓＋小键盘 1',
    '替身重拳低身突进破甲，自带破防判定；命中防御或冲刺中的对手可直接破防，命中后可取消接特色技。',
    'jo-slide', 3.2, {
      actionIds: ['banana-jo-slide'],
      command: { key: 'A', direction: 'down', posture: 'ground', form: 'jo' }
    }),
  entry('banana', 'jo-air-dive', '白金流星俯冲', '觉醒空中普攻', 'JO 形态下空中按 J', 'JO 形态下空中按小键盘 1',
    '在空中斜向高速俯冲下砸，可穿透平台并在命中后裹挟敌人一同落地重击。',
    'jo-air-dive', 3.2, {
      actionIds: ['banana-jo-air-dive'],
      command: { key: 'A', posture: 'air', form: 'jo' }
    }),
  entry('banana', 'jo-sheer-heart', '第二炸弹·枯萎穿心攻击', '觉醒进攻技', 'JO 形态下按 U；地面、空中均可', 'JO 形态下按小键盘 4；地面、空中均可',
    '放出沿地面巡逻的穿心攻击战车；敌人进入感知半径后锁定并高速追击，42 帧后发生强力爆炸（场上同时限存在 1 个，命中额外+28 气）。',
    'jo-sheer-heart', 4.4, {
      actionIds: ['banana-jo-sheer-heart'],
      command: { key: 'B', form: 'jo' },
      tips: ['战车可被对手击毁（90 耐久）；未锁定前直线巡逻，到达寿命也会爆破。']
    }),
  entry('banana', 'jo-anti-air', '白金·空压连殴', '觉醒方向变招', 'JO 形态下 W＋U；地面、空中均可', 'JO 形态下 ↑＋小键盘 4；地面、空中均可',
    '向斜上方打出三段连续替身重拳，逐段抬升并击飞对手，命中额外+12 气，可取消接跳跃或特色技。',
    'jo-anti-air', 3.2, {
      actionIds: ['banana-jo-anti-air'],
      command: { key: 'B', direction: 'up', form: 'jo' }
    }),
  entry('banana', 'jo-kq-bomb', '第一炸弹·炸弹硬币', '觉醒特色技', 'JO 形态下按 I；地面、空中均可', 'JO 形态下按小键盘 5；地面、空中均可',
    '投出可小幅前向追踪的炸弹硬币，命中敌人造成伤害并在其身上留下持续 4 秒（240 帧）的炸弹标记；挥拳打中飞行的硬币可将其高速击飞。',
    'jo-kq-bomb', 3.2, {
      actionIds: ['banana-kq-bomb'],
      command: { key: 'C', form: 'jo' },
      tips: ['硬币可被对手打掉（45 耐久）；命中或标记后可再按 I 远程引爆。']
    }),
  entry('banana', 'jo-kq-detonate', '第一炸弹·起爆', '觉醒特色技', 'JO 形态下场上存在硬币或标记时再按 I', 'JO 形态下场上存在硬币或标记时再按小键盘 5',
    '当场上存在己方硬币或敌人带有炸弹标记（900 距离内）时再按特色技，立即远程引爆造成高额范围伤害并击飞倒地。',
    'jo-kq-detonate', 3.8, {
      actionIds: ['banana-kq-detonate'],
      command: { key: 'C', form: 'jo', condition: 'bomb-or-mark-active' },
      tips: ['对带标记目标起爆若命中非无敌状态可直接结算伤害。']
    }),
  entry('banana', 'the-world', '世界·时间停止', '觉醒大招', 'JO 形态下两格气时地面按 O', 'JO 形态下两格气时地面按小键盘 6',
    '冻结时间并瞬移至有效距离（380 单位）内的敌人身旁连续打击，时间恢复瞬间触发无视防御的强力终结一击并击飞倒地。',
    'the-world', 4.6, {
      actionIds: ['banana-the-world'],
      command: { key: 'ULT', posture: 'ground', form: 'jo' },
      cost: '两格气（需 JO 形态）',
      tips: ['对手超出 380 距离或处于无敌保护时会直接空放收招。']
    }),

  // ================= 咕咕嘎嘎 (gaga) =================
  entry('gaga', 'combo', '五连电线杆', '普攻', '连续按 J，最多五段', '连续按小键盘 1，最多五段',
    '前鳍直击→转身反拍→电线杆横扫→电线杆反扫→电线杆挑飞（强制倒地）。前两段命中可取消接冲锋挑击或冲刺，三四段命中可取消接进攻技。',
    'combo', 4.4, {
      actionIds: ['gaga-flipper-jab', 'gaga-flipper-backhand', 'gaga-pole-sweep', 'gaga-pole-backsweep', 'gaga-pole-launch'],
      command: { key: 'A', repeat: 5 },
      tips: ['电线杆横扫与反扫拥有较长横向判定距离。']
    }),
  entry('gaga', 'lift', '冲锋挑击', '方向变招', '地面 W＋J', '地面 ↑＋小键盘 1',
    '向前快速冲锋并上挑击飞对手，命中后可取消接跳跃或冲刺进行追击。',
    'lift', 2.8, {
      actionIds: ['gaga-flipper-lift'],
      command: { key: 'A', direction: 'up', posture: 'ground' }
    }),
  entry('gaga', 'slide', '破防滑铲', '方向变招', '地面 S＋J', '地面 ↓＋小键盘 1',
    '贴地高速滑铲突进，自带破防判定；命中持续防御或冲刺闪避中的对手可直接破防并造成正常伤害。',
    'slide', 3.0, {
      actionIds: ['gaga-belly-slide'],
      command: { key: 'A', direction: 'down', posture: 'ground' },
      tips: ['站在高台上同时按下方向与跳跃会优先执行下穿平台。']
    }),
  entry('gaga', 'air', '空中鳍击', '普攻', '空中按 J', '空中按小键盘 1',
    '在空中挥动前鳍攻击身前对手。',
    'air', 2.8, {
      actionIds: ['gaga-air-flipper'],
      command: { key: 'A', posture: 'air' }
    }),
  entry('gaga', 'sword-slash', '宏愿·源石剑波', '进攻技', '地面按 U', '地面按小键盘 4',
    '向前挥斩出一道飞行金色源石剑波，命中对手造成伤害并在其身上附加持续 4 秒（240 帧）的源石晶印。',
    'sword-slash', 3.0, {
      actionIds: ['gaga-sword-slash'],
      command: { key: 'B', posture: 'ground' },
      tips: ['附着源石晶印后可用 W＋U 敕令碎晶引爆追加伤害。']
    }),
  entry('gaga', 'sword-rise', '宏愿·敕令碎晶', '方向变招', '地面 W＋U', '地面 ↑＋小键盘 4',
    '向上挥剑引爆 900 距离内带有源石晶印的目标，触发碎晶追击（+46 伤害、更高挑飞与推力）；若未命中带印目标则在前方召出晶柱。',
    'sword-rise', 4.0, {
      actionIds: ['gaga-sword-rise'],
      command: { key: 'B', direction: 'up', posture: 'ground' },
      tips: ['演示先用 U 挂上晶印，再按 W＋U 触发碎晶引爆。']
    }),
  entry('gaga', 'ground-throw', '投掷电线杆', '方向变招', '地面 S＋U', '地面 ↓＋小键盘 4',
    '面向目标平直抛掷一根电线杆，进行中距离直线压制。',
    'ground-throw', 3.0, {
      actionIds: ['gaga-ground-pole-throw'],
      command: { key: 'B', direction: 'down', posture: 'ground' }
    }),
  entry('gaga', 'air-throw', '空投电线杆', '进攻技', '空中按 U', '空中按小键盘 4',
    '在空中向斜下方高速投掷电线杆，压制地面与低空对手。',
    'air-throw', 3.0, {
      actionIds: ['gaga-air-pole-throw'],
      command: { key: 'B', posture: 'air' }
    }),
  entry('gaga', 'air-dive', '宏愿·断空俯冲', '方向变招', '空中 S＋U', '空中 ↓＋小键盘 4',
    '在空中持剑向斜下方高速俯冲斩击，着陆平台或地面时停止。',
    'air-dive', 3.0, {
      actionIds: ['gaga-air-sword-dive'],
      command: { key: 'B', direction: 'down', posture: 'air' }
    }),
  entry('gaga', 'turret', '部署双管炮塔', '特色技', '地面按 I', '地面按小键盘 5',
    '向前抛投炮塔箱体（砸中造成伤害），落地 20 帧展开成双管炮塔并震开周围敌人，随后每 2 秒自动瞄准发射激光弹（3 秒冷却，存在 30 秒）。',
    'turret', 4.8, {
      actionIds: ['gaga-turret-deploy', 'gaga-turret-bolt'],
      command: { key: 'C', posture: 'ground' },
      tips: ['双管炮塔与榴弹炮台可同时存在各 1 座，可被对手攻击摧毁（90 耐久）。']
    }),
  entry('gaga', 'howitzer', '空投榴弹炮', '特色技', '空中按 I', '空中按小键盘 5',
    '在空中抛投榴弹炮箱体，落地展开后每 2 秒向目标方向抛射一发高爆榴弹造成范围爆炸伤害（3 秒冷却，存在 30 秒）。',
    'howitzer', 4.8, {
      actionIds: ['gaga-howitzer-deploy', 'gaga-turret-grenade'],
      command: { key: 'C', posture: 'air' },
      tips: ['榴弹落地或命中敌人都会产生范围爆炸。']
    }),
  entry('gaga', 'overclock', '供电桩·增压力场', '方向变招', '地面 W＋I', '地面 ↑＋小键盘 5',
    '在身前锤击立起一座供电桩（6 秒冷却、存在 6 秒、半径 400 单位），自身攻击命中近身目标并使力场范围内己方炮台充能速度翻倍。',
    'overclock', 5.2, {
      actionIds: ['gaga-turret-overclock'],
      command: { key: 'C', direction: 'up', posture: 'ground' },
      tips: ['演示先部署双管炮塔，再于旁立起供电桩展示射速翻倍。']
    }),
  entry('gaga', 'xiranite-guard', '息壤防反', '方向变招', '地面 S＋I，正面受击触发', '地面 ↓＋小键盘 5，正面受击触发',
    '展开短暂的息壤护盾架势；在有效窗口（第 2–13 帧）内接住来自正面的攻击时，立即触发“息壤·晶刺反震”击飞并击倒对手。',
    'xiranite-guard', 3.6, {
      actionIds: ['gaga-xiranite-guard', 'gaga-xiranite-burst'],
      command: { key: 'C', direction: 'down', posture: 'ground', trigger: 'incoming-frontal-hit' },
      tips: ['防反窗口较短，需要预判对手出手时机；背面攻击无法防反。']
    }),
  entry('gaga', 'ultimate', '帝江', '大招', '三格气时地面按 O', '三格气时地面按小键盘 6',
    '特写演出期间战场时停，随后从高空斜向召唤“帝江号”高速俯冲砸击对手落点，造成无视普通地面防御的超高伤害并击飞倒地。',
    'ultimate', 4.6, {
      actionIds: ['gaga-summon-dijiang'],
      command: { key: 'ULT', posture: 'ground' },
      cost: '三格气',
      tips: ['若目标在移动平台上，召唤会提前预判平台位移轨迹。']
    }),
  entry('gaga', 'cannon', '近身炮击', '战术大招', '一格气时地面 W＋O', '一格气时地面 ↑＋小键盘 6',
    '消耗一格气瞬间进行近身重炮轰击，快速打出高额伤害与强力击退。',
    'cannon', 3.0, {
      actionIds: ['gaga-close-cannon'],
      command: { key: 'ULT', direction: 'up', posture: 'ground' },
      cost: '一格气'
    })
];

export const characters = [
  { id: 'banana', name: '香蕉猫', tagline: '四连爪击、眼泪控场与 JO 化替身觉醒。' },
  { id: 'gaga', name: '咕咕嘎嘎', tagline: '五连电线杆、源石剑波、炮台矩阵与帝江召唤。' }
];

export const commonControls = [
  { name: '移动／方向修饰', p1: 'A／D 移动，W／S 修饰方向', p2: '←／→ 移动，↑／↓ 修饰方向' },
  { name: '跳跃／二段跳', p1: 'K', p2: '小键盘 2' },
  { name: '防御', p1: '地面按住 S', p2: '地面按住 ↓' },
  { name: '地面／空中冲刺', p1: 'L', p2: '小键盘 3' },
  { name: '下穿平台', p1: 'S＋K', p2: '↓＋小键盘 2' },
  { name: '普攻／进攻技／特色技／大招', p1: 'J／U／I／O', p2: '小键盘 1／4／5／6' }
];
