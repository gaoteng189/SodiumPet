import type { PetSave } from './petState'
import { JOBS, levelOf } from './petState'

export interface Achievement {
  id: string
  title: string
  desc: string
  icon: string
  check: (s: PetSave) => boolean
}

function uses(s: PetSave): number {
  return Object.entries(s.counters)
    .filter(([k]) => k.startsWith('use:'))
    .reduce((a, [, v]) => a + v, 0)
}
function buys(s: PetSave): number {
  return Object.entries(s.counters)
    .filter(([k]) => k.startsWith('buy:'))
    .reduce((a, [, v]) => a + v, 0)
}
function jobCount(s: PetSave, kind?: 'work' | 'study' | 'play'): number {
  return Object.entries(s.counters)
    .filter(([k]) => k.startsWith('job:'))
    .filter(([k]) => {
      if (!kind) return true
      const job = JOBS.find((j) => j.id === k.slice(4))
      return job?.kind === kind
    })
    .reduce((a, [, v]) => a + v, 0)
}
function hours(s: PetSave): number {
  return s.playtimeMs / 3600000
}

export const ACHIEVEMENTS: Achievement[] = [
  { id: 'first_job', title: '第一次打工', desc: '完成 1 次任务', icon: '🧪', check: (s) => s.jobsDone >= 1 },
  { id: 'job10', title: '熟练工', desc: '完成 10 次任务', icon: '⚗️', check: (s) => s.jobsDone >= 10 },
  { id: 'job50', title: '实验狂人', desc: '完成 50 次任务', icon: '🔬', check: (s) => s.jobsDone >= 50 },
  { id: 'job150', title: '苦力', desc: '完成 150 次任务', icon: '💪', check: (s) => s.jobsDone >= 150 },
  { id: 'job400', title: '实验室钉子户', desc: '完成 400 次任务', icon: '🧫', check: (s) => s.jobsDone >= 400 },
  { id: 'money1k', title: '小赚一笔', desc: '经费达到 1000', icon: '💰', check: (s) => s.money >= 1000 },
  { id: 'money5k', title: '家财万贯', desc: '经费达到 5000', icon: '💎', check: (s) => s.money >= 5000 },
  { id: 'money20k', title: '十万元户', desc: '经费达到 20000', icon: '🏦', check: (s) => s.money >= 20000 },
  { id: 'lv5', title: '入轨', desc: '等级达到 5', icon: '🌟', check: (s) => levelOf(s.exp) >= 5 },
  { id: 'lv10', title: '十级选手', desc: '等级达到 10', icon: '✨', check: (s) => levelOf(s.exp) >= 10 },
  { id: 'lv20', title: '渐入佳境', desc: '等级达到 20', icon: '🌱', check: (s) => levelOf(s.exp) >= 20 },
  { id: 'lv40', title: '资深', desc: '等级达到 40', icon: '🌳', check: (s) => levelOf(s.exp) >= 40 },
  { id: 'lv60', title: '大人物', desc: '等级达到 60', icon: '👑', check: (s) => levelOf(s.exp) >= 60 },
  { id: 'lv100', title: '满级（某种意义上）', desc: '等级达到 100', icon: '🏆', check: (s) => levelOf(s.exp) >= 100 },
  { id: 'bond50', title: '关系不错', desc: '好感度达到 50', icon: '🫶', check: (s) => s.stats.bond >= 50 },
  { id: 'bond100', title: '很亲近', desc: '好感度达到 100', icon: '💞', check: (s) => s.stats.bond >= 100 },
  { id: 'bond200', title: '才没有很喜欢呢', desc: '好感度达到 150', icon: '💖', check: (s) => s.stats.bond >= 150 },
  { id: 'bond400', title: '阿姨洗铁路', desc: '好感度达到 190', icon: '💗', check: (s) => s.stats.bond >= 190 },
  { id: 'use10', title: '会照顾人', desc: '累计使用物品 10 次', icon: '🧃', check: (s) => uses(s) >= 10 },
  { id: 'use50', title: '投喂狂', desc: '累计使用物品 50 次', icon: '🍱', check: (s) => uses(s) >= 50 },
  { id: 'use150', title: '人形投喂机', desc: '累计使用物品 150 次', icon: '🍰', check: (s) => uses(s) >= 150 },
  { id: 'buy10', title: '开始消费', desc: '累计购买 10 次', icon: '🛒', check: (s) => buys(s) >= 10 },
  { id: 'buy50', title: '买买买', desc: '累计购买 50 次', icon: '🛍️', check: (s) => buys(s) >= 50 },
  { id: 'buy200', title: '购物达人', desc: '累计购买 200 次', icon: '🏬', check: (s) => buys(s) >= 200 },
  { id: 'work20', title: '打工魂', desc: '累计工作 20 次', icon: '🧰', check: (s) => jobCount(s, 'work') >= 20 },
  { id: 'work100', title: '老板逼的', desc: '累计工作 100 次', icon: '🏭', check: (s) => jobCount(s, 'work') >= 100 },
  { id: 'study20', title: '你居然真的在学习', desc: '累计学习 20 次', icon: '📚', check: (s) => jobCount(s, 'study') >= 20 },
  { id: 'study100', title: '卷王', desc: '累计学习 100 次', icon: '📖', check: (s) => jobCount(s, 'study') >= 100 },
  { id: 'play20', title: '摸鱼专家', desc: '累计玩耍 20 次', icon: '🎮', check: (s) => jobCount(s, 'play') >= 20 },
  { id: 'play100', title: '摸鱼宗师', desc: '累计玩耍 100 次', icon: '🎲', check: (s) => jobCount(s, 'play') >= 100 },
  { id: 'hour1', title: '一小时了', desc: '陪她在线 1 小时', icon: '⏰', check: (s) => hours(s) >= 1 },
  { id: 'hour10', title: '半天过去了', desc: '陪她在线 10 小时', icon: '🌗', check: (s) => hours(s) >= 10 },
  { id: 'hour50', title: '一起很久了', desc: '陪她在线 50 小时', icon: '🌙', check: (s) => hours(s) >= 50 },
  { id: 'hour200', title: '养猪能手', desc: '陪她在线 200 小时', icon: '🐷', check: (s) => hours(s) >= 200 },
  { id: 'oil20', title: '石蜡油爱好者', desc: '累计使用石蜡油 20 次', icon: '🛢️', check: (s) => ((s.counters['use:oil'] ?? 0) + (s.counters['use:oil_plus'] ?? 0)) >= 20 },
  { id: 'book10', title: '书虫', desc: '累计看书（教材类）10 次', icon: '📗', check: (s) => {
      let n = 0
      for (const id of ['book1', 'book2', 'book3', 'book4', 'book5', 'book6', 'book7']) {
        n += s.counters['use:' + id] ?? 0
      }
      return n >= 10
    } },
  { id: 'gift5', title: '有礼物真方便是吗', desc: '累计送礼物 5 次', icon: '🎁', check: (s) => {
      let n = 0
      for (const k of Object.keys(s.counters)) {
        if (!k.startsWith('use:')) continue
        const id = k.slice(4)
        if (['notebook', 'bookmark', 'cucrystal', 'chlorine', 'cobaltglass', 'benzene', 'copperwire', 'pencil', 'note', 'flamepin'].includes(id)) {
          n += s.counters[k]
        }
      }
      return n >= 5
    } },
  { id: 'photo5', title: '摄影师', desc: '拍下 5 张照片', icon: '📷', check: (s) => (s.counters['photo:capture'] ?? 0) >= 5 },
  { id: 'birthday_set', title: '记住你的生日', desc: '设置主人生日', icon: '🎂', check: (s) => s.birthday.length === 5 }
]
