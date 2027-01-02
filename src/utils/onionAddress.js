// The Tor version of this site. The footer links to it.
export const ONION_ADDRESS = '4rlsda4fohj5yqkdkiksm6hs3zdsed7swwdjb2zmvpfwogja4zk3g6qd.onion'

export const isOnionAddress = (address) => /^[a-z2-7]{56}\.onion$/.test(address)
