import { describe, expect, it } from 'vitest'
import { LAVA_FALLS, lavaGeometry } from './LairLava'
import { swingLamp } from './LairReefShapes'
import { ALARM_SECONDS, alarmLevel, createAlarm } from './LairSilo'

describe('the lair in motion', () => {
    it('sounds the alarm for a press or for the rocket, and calms again', () => {
        const alarm = createAlarm()
        expect(alarmLevel(alarm, 10)).toBe(0)
        alarm.start = 10
        expect(alarmLevel(alarm, 11)).toBe(1)
        expect(alarmLevel(alarm, 10 + ALARM_SECONDS + 0.1)).toBe(0)
        // The countdown raises it by itself, and lets it go.
        alarm.drill = 0.6
        expect(alarmLevel(alarm, 100)).toBe(0.6)
        alarm.drill = 0
        expect(alarmLevel(alarm, 100)).toBe(0)
    })

    it('swings a lamp and lets it settle, never past its stop', () => {
        const lamp = { x: 0, z: 0, speedX: 0, speedZ: 0, stiffness: 7 }
        let widest = 0
        for (let step = 0; step < 600; step += 1) {
            swingLamp(lamp, { x: step < 120 ? 6 : 0, z: 0 }, 1 / 60)
            widest = Math.max(widest, Math.abs(lamp.x))
        }
        expect(widest).toBeGreaterThan(0.2)
        expect(widest).toBeLessThanOrEqual(0.32)
        for (let step = 0; step < 3600; step += 1) swingLamp(lamp, { x: 0, z: 0 }, 1 / 60)
        expect(Math.abs(lamp.x)).toBeLessThan(0.01)
    })
    it('keeps the lava in its trenches and the falls against the wall', () => {
        const geometry = lavaGeometry(false)
        const position = geometry.getAttribute('position')
        const lava = geometry.getAttribute('lava')
        for (let index = 0; index < position.count; index += 1) {
            const x = Math.abs(position.getX(index))
            // Clear of the pipes (which stand out to x 11.05) where they pass.
            if (lava.getX(index) && Math.abs(position.getY(index) - 2.75) < 0.5) expect(x).toBeGreaterThan(10.75)
            else expect(x).toBeGreaterThan(8.7)
        }
        expect(LAVA_FALLS.length).toBeGreaterThan(2)
    })
})
