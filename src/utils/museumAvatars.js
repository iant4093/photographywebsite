export const MUSEUM_AVATARS = [
    { id: 'aisha', name: 'Aisha' },
    { id: 'andre', name: 'Andre' },
    { id: 'arjun', name: 'Arjun' },
    { id: 'emma', name: 'Emma' },
    { id: 'ethan', name: 'Ethan' },
    { id: 'kenji', name: 'Kenji' },
    { id: 'luca', name: 'Luca' },
    { id: 'mei', name: 'Mei' },
    { id: 'olivia', name: 'Olivia' },
    { id: 'priya', name: 'Priya' },
]

export function museumAvatarSeed(id) {
    let hash = 2166136261
    for (let i = 0; i < id.length; i++) {
        hash = Math.imul(hash ^ id.charCodeAt(i), 16777619)
    }
    return hash >>> 0
}

export function museumAvatarForVisitor(id) {
    return MUSEUM_AVATARS[museumAvatarSeed(id) % MUSEUM_AVATARS.length]
}

// A roster entry names its chosen avatar by id (`avatar` or `avatarId`);
// development demos carry the avatar itself. Unknown or missing choices
// fall back to a stable pick from the visitor id.
export function museumAvatarForRosterVisitor(visitor) {
    const choice = visitor.avatar ?? visitor.avatarId
    if (choice && typeof choice === 'object' && MUSEUM_AVATARS.some(avatar => avatar.id === choice.id)) return choice
    return MUSEUM_AVATARS.find(avatar => avatar.id === choice) ?? museumAvatarForVisitor(visitor.id)
}

export function museumAvatarPreviewView(painting) {
    const [x, , z] = painting.position
    const [nx, , nz] = painting.normal
    const avatarX = x + nx * 2.15
    const avatarZ = z + nz * 2.15
    const cameraX = avatarX + nx * 2.32 + nz * 0.91
    const cameraZ = avatarZ + nz * 2.32 - nx * 0.91
    const yaw = Math.atan2(avatarX - cameraX, avatarZ - cameraZ) + 0.22
    return { avatarX, avatarZ, cameraX, cameraZ, yaw }
}
