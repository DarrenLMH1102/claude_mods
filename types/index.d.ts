export type Species =
  | 'pikachu'
  | 'eevee'
  | 'bulbasaur'
  | 'charmander'
  | 'psyduck'
  | 'squirtle'
  | 'jigglypuff'

export type Critter = {
  id: string
  type: string
  label: string
  species: Species
  status: 'working' | 'idle' | 'done'
  tool: string
  target: string
  count: number
  doneTick: number
}

declare module 'claude-code' {
  interface PluginState {
    'pokemon-agents': {
      critters: Shaped<Critter[]>
      tick: Shaped<number>
    }
  }
}
