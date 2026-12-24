import { expect, it } from 'vitest'
import SecretInput from '../src/components/SecretInput.vue'

it('is called what Framework7 needs to put it into the card of a list', () => {
  expect(SecretInput.name).toContain('f7-list-input')
})
