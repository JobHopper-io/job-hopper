import { assertEquals } from 'jsr:@std/assert@1'
import { isBot, parseLandingEvent, userAgentShort } from '../landing-events.ts'

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1'
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36'
const SAMSUNG = 'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36'

Deno.test('landing events: parses valid beacons, trims and caps optional fields', () => {
  const ev = parseLandingEvent(JSON.stringify({ page: 'lp2', event: 'cta_click', tj_click_id: ' abc ', utm_campaign: 'x'.repeat(300), utm_content: '' }))
  assertEquals(ev, { page: 'lp2', event: 'cta_click', tj_click_id: 'abc', utm_campaign: 'x'.repeat(200), utm_content: null })
})

Deno.test('landing events: rejects unknown pages/events and junk', () => {
  assertEquals(parseLandingEvent(JSON.stringify({ page: 'lp3', event: 'page_view' })), null)
  assertEquals(parseLandingEvent(JSON.stringify({ page: 'lp1', event: 'drop table' })), null)
  assertEquals(parseLandingEvent('not json'), null)
  assertEquals(parseLandingEvent('null'), null)
  assertEquals(parseLandingEvent(JSON.stringify({ page: 'lp1', event: 'page_view', pad: 'x'.repeat(3000) })), null)
})

Deno.test('landing events: bots and empty user agents are dropped', () => {
  assertEquals(isBot(''), true)
  assertEquals(isBot('Mozilla/5.0 (Linux; Android 11; moto g power (2022)) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 Chrome-Lighthouse'), true)
  assertEquals(isBot('Mozilla/5.0 (compatible; Googlebot/2.1)'), true)
  assertEquals(isBot(IPHONE), false)
})

Deno.test('landing events: user agent is reduced to os/browser', () => {
  assertEquals(userAgentShort(IPHONE), 'ios/safari')
  assertEquals(userAgentShort(ANDROID), 'android/chrome')
  assertEquals(userAgentShort(SAMSUNG), 'android/samsung')
  assertEquals(userAgentShort(IPHONE.replace('Safari/604.1', 'Instagram 300.0')), 'ios/in-app')
})
