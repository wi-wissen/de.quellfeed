import { afterAll, beforeAll, expect, it } from 'vitest'
import { chromium } from 'playwright'
import { ServerSession } from '@quell-feed/core/server.js'
import { PASSWORD, linkIn, signInAdmin, sleep, startMail, startServer, startSite, until } from './harness.mjs'

// The app as a website, on the server it belongs to, in a real browser. Needs
// `npm run build:web` first.

let mail
let server
let site
let provider
let browser
const problems = []

beforeAll(async () => {
  mail = await startMail()
  site = await startSite((req, res) => {
    // Latin-1, as old websites are.
    res.writeHead(200, { 'content-type': 'text/html; charset=iso-8859-1' })
    const text = 'Die Größe des Hafens überraschte alle, die an diesem Morgen kamen. '.repeat(8)
    res.end(
      Buffer.from(
        `<html lang="de"><head><title>Der Hafen</title></head><body><article><h1>Der Hafen</h1><p>${text}</p><p>${text}</p></article></body></html>`,
        'latin1',
      ),
    )
  })
  provider = await startSite(async (req, res) => {
    for await (const part of req) void part
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    for (const word of ['Ein', ' stiller', ' Morgen.']) {
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: word } }] })}\n\n`)
      await sleep(50)
    }
    res.end('data: [DONE]\n\n')
  })
  server = await startServer({
    SIGNUP: 'approval',
    SMTP_HOST: '127.0.0.1',
    SMTP_PORT: mail.port,
    ALLOW_PRIVATE_HOSTS: 'true',
    AI_BASE_URL: provider.url,
    AI_API_KEY: 'key',
    AI_MODEL: 'model',
  })
  browser = await chromium.launch()
})
afterAll(async () => {
  await browser?.close()
  await server?.stop()
  for (const helper of [mail, site, provider]) helper?.stop()
})

async function open(url = server.baseUrl) {
  const context = await browser.newContext({ locale: 'en-US' })
  // The site with the rules for single websites hangs. Articles have to open all the same.
  await context.route('https://quellfeed.de/**', () => {})
  const page = await context.newPage()
  page.setDefaultTimeout(10000)
  page.on('pageerror', err => problems.push(err.message))
  page.on('console', message => {
    if (/Content Security Policy/.test(message.text())) problems.push(message.text())
  })
  await page.goto(url)
  return page
}

async function fillIn(page, email) {
  await page.locator('.server-form input[type=email]').fill(email)
  // By hand, because the button that reveals the password sits in the same field.
  await page.locator('.server-form ul input[type=password]').click()
  await page.keyboard.type(PASSWORD)
}

const form = page => page.locator('[data-name=settings-server]')

it('takes someone from the first visit to the summary of an article, and to the next device', async () => {
  // The website opens on the login and does not ask for an address.
  const page = await open()
  await form(page).waitFor()
  expect(await page.locator('.server-form input[type=url]').count()).toBe(0)

  await fillIn(page, 'lena@example.com')
  await form(page).getByText('Create account').click()
  await page.getByText('We have sent you an email').waitFor()

  const confirmed = await open(linkIn(await mail.next('lena@example.com'), 'verify_email'))
  await confirmed.getByText('Your email address is confirmed').waitFor()
  await fillIn(confirmed, 'lena@example.com')
  await form(confirmed).getByText('Sign in', { exact: true }).click()
  await confirmed.getByText('Your account is waiting for approval').waitFor()

  await (await signInAdmin(server)).approve('lena@example.com')
  await form(confirmed).getByText('Check again').click()
  await confirmed.getByText('Changes go to the server by themselves').waitFor()

  // Add a page; the server fetches it.
  await confirmed.locator('.tab-link').first().click()
  await confirmed.locator('#view-saved .fab a').click()
  await confirmed.locator('[data-name=add-link] input').fill(`${site.url}/hafen`)
  await confirmed.locator('[data-name=add-link] input').press('Enter')
  await confirmed.getByText('Der Hafen').first().waitFor()

  // It goes to the server by itself.
  const lena = await ServerSession.login(server.baseUrl, 'lena@example.com', PASSWORD)
  await until(async () => (await lena.pullLibrary()).items.length === 1, 'the article on the server')

  // The same person somewhere else.
  const second = await open()
  await fillIn(second, 'lena@example.com')
  await form(second).getByText('Sign in', { exact: true }).click()
  await second.getByText('Changes go to the server by themselves').waitFor()
  await second.locator('.tab-link').first().click()
  await second.getByText('Der Hafen').first().click()
  await second.frameLocator('iframe').getByText('Größe des Hafens').first().waitFor()

  // The server's AI was switched on with the login.
  await second
    .getByRole('link', { name: 'Summarize' })
    .or(second.getByRole('button', { name: 'Summarize' }))
    .first()
    .click()
  await second.getByText('Ein stiller Morgen.').waitFor()

  expect(problems).toEqual([])
})

it('says what is wrong with a login', async () => {
  const page = await open()
  await fillIn(page, 'nobody@example.com')
  await page.locator('.server-form input[type=password]').press('Enter')
  await form(page).getByText('Email or password is wrong').waitFor()
})

it('lets someone back in who has forgotten their password', async () => {
  await (await signInAdmin(server)).createUser('paul@example.com')
  const page = await open()
  await page.locator('.server-form input[type=email]').fill('paul@example.com')
  await form(page).getByText('Forgot password').click()
  const link = linkIn(await mail.next('paul@example.com'), 'reset_password')

  const reset = await open(link)
  for (const field of await reset.locator('input[type=password]').all()) await field.fill('Another-pass-1')
  await reset.locator('button[type=submit], input[type=submit]').first().click()
  await until(
    () =>
      ServerSession.login(server.baseUrl, 'paul@example.com', 'Another-pass-1').then(
        () => true,
        () => false,
      ),
    'the new password',
  )
  await expect(ServerSession.login(server.baseUrl, 'paul@example.com', PASSWORD)).rejects.toThrow()
})
