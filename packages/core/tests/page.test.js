import { describe, expect, it } from 'vitest'
import { decodePage, readPageMetadata } from '../src/page.js'

const latin1 = text => Uint8Array.from(text, char => char.charCodeAt(0))
const parse = html => new DOMParser().parseFromString(html, 'text/html')

describe('decodePage', () => {
  it.each([
    ['the header', latin1('Größe'), 'text/html; charset=ISO-8859-1'],
    ['the XML declaration', latin1('<?xml version="1.0" encoding="iso-8859-1"?>Größe'), 'text/xml'],
    ['a meta tag', latin1('<meta charset="windows-1252">Größe'), ''],
    ['nothing: UTF-8', new TextEncoder().encode('Größe'), ''],
    ['nonsense: UTF-8', new TextEncoder().encode('Größe'), 'text/html; charset=nonsense'],
  ])('believes %s', (_, bytes, type) => {
    expect(decodePage(bytes, type)).toContain('Größe')
  })
})

describe('readPageMetadata', () => {
  const canonical = href =>
    readPageMetadata(parse(`<link rel="canonical" href="${href}">`), 'https://www.example.com/a?utm=1').url

  it('takes the address the page gives itself, within its own site', () => {
    expect(canonical('/a')).toBe('https://www.example.com/a')
    expect(canonical('https://m.example.com/a')).toBe('https://m.example.com/a')
    expect(canonical('https://example.com/a')).toBe('https://example.com/a')
  })

  it('does not let a page pass itself off as another', () => {
    expect(canonical('https://bank.example/login')).toBe('https://www.example.com/a?utm=1')
    expect(canonical('javascript:alert(1)')).toBe('https://www.example.com/a?utm=1')
  })
})
