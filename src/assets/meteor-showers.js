// IMO 2026 Meteor Shower Calendar, tables 5 and 6.
// https://www.imo.net/files/meteor-shower/cal2026.pdf
// Dates are recurring UTC month-days. Radiant samples are J2000 RA and Dec in degrees.
const showers = [
  { code: 'QUA', name: 'Quadrantids', zh: '象限仪座流星雨', start: '12-28', end: '01-12', samples: [['12-30', 226, 50], ['01-05', 231, 49], ['01-10', 234, 48]] },
  { code: 'LYR', name: 'April Lyrids', zh: '天琴座流星雨', start: '04-14', end: '04-30', samples: [['04-15', 263, 34], ['04-20', 269, 34], ['04-25', 274, 34], ['04-30', 279, 34]] },
  { code: 'ETA', name: 'Eta Aquariids', zh: '宝瓶座η流星雨', start: '04-19', end: '05-28', samples: [['04-20', 323, -7], ['04-30', 332, -3], ['05-10', 341, 1], ['05-25', 353, 7]] },
  { code: 'SDA', name: 'Southern Delta Aquariids', zh: '南宝瓶座δ流星雨', start: '07-12', end: '08-23', samples: [['07-10', 325, -19], ['07-20', 333, -18], ['07-30', 340, -16], ['08-10', 349, -13], ['08-20', 356, -11]] },
  { code: 'PER', name: 'Perseids', zh: '英仙座流星雨', start: '07-17', end: '08-24', samples: [['07-15', 6, 50], ['07-20', 11, 52], ['07-30', 29, 54], ['08-10', 45, 57], ['08-15', 51, 58], ['08-25', 63, 58]] },
  { code: 'DRA', name: 'Draconids', zh: '天龙座流星雨', start: '10-06', end: '10-10', samples: [['10-10', 262, 54]] },
  { code: 'ORI', name: 'Orionids', zh: '猎户座流星雨', start: '10-02', end: '11-07', samples: [['10-05', 85, 14], ['10-15', 91, 15], ['10-20', 94, 16], ['10-30', 101, 16], ['11-05', 105, 17]] },
  { code: 'LEO', name: 'Leonids', zh: '狮子座流星雨', start: '11-06', end: '11-30', samples: [['11-10', 147, 24], ['11-15', 150, 23], ['11-20', 153, 21], ['11-25', 156, 20], ['11-30', 159, 19]] },
  { code: 'GEM', name: 'Geminids', zh: '双子座流星雨', start: '12-04', end: '12-20', samples: [['12-05', 103, 33], ['12-10', 108, 33], ['12-15', 113, 33], ['12-20', 118, 32]] },
  { code: 'URS', name: 'Ursids', zh: '小熊座流星雨', start: '12-17', end: '12-26', samples: [['12-20', 217, 76], ['12-25', 217, 74]] }
]

const dayMs = 86400000
const referenceYearStart = Date.UTC(2000, 0, 1)
const daysInReferenceYear = 366

function dayOfYear (month, day) {
  return (Date.UTC(2000, month - 1, day) - referenceYearStart) / dayMs
}

function monthDayIndex (value) {
  const [month, day] = value.split('-').map(Number)
  return dayOfYear(month, day)
}

function daysSince (start, day) {
  return (day - start + daysInReferenceYear) % daysInReferenceYear
}

const catalog = showers.map(({ code, name, zh, start, end, samples }) => {
  const startDay = monthDayIndex(start)
  return {
    code,
    name,
    zh,
    startDay,
    duration: daysSince(startDay, monthDayIndex(end)),
    // A sample can precede the first active day, including across New Year's Day.
    samples: samples.map(([date, ra, dec]) => {
      const offset = daysSince(startDay, monthDayIndex(date))
      return { offset: offset > 183 ? offset - daysInReferenceYear : offset, ra, dec }
    })
  }
})

export function activeMeteorShowers (date) {
  const day = dayOfYear(date.getUTCMonth() + 1, date.getUTCDate())
  return catalog.flatMap(({ code, name, zh, startDay, duration, samples }) => {
    const offset = daysSince(startDay, day)
    if (offset > duration) return []

    const upper = samples.findIndex(sample => sample.offset >= offset)
    const first = samples[Math.max(0, upper - 1)]
    const last = samples[upper]
    if (!last) {
      const { ra, dec } = samples[samples.length - 1]
      return [{ code, name, zh, ra, dec }]
    }
    const t = upper === 0 ? 0 : (offset - first.offset) / (last.offset - first.offset)
    const raDelta = ((last.ra - first.ra + 540) % 360) - 180
    const ra = (first.ra + raDelta * t + 360) % 360
    const dec = first.dec + (last.dec - first.dec) * t
    return [{ code, name, zh, ra, dec }]
  })
}
