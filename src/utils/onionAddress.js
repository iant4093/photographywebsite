// The Tor version of this site, such as 'abc…xyz.onion'. The footer shows it once this is set.
export const ONION_ADDRESS = ''

export const isOnionAddress = (address) => /^[a-z2-7]{56}\.onion$/.test(address)
