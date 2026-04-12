export type RingConfig = {
  innerRadius: number;
  outerRadius: number;
  color: string;
  tiltX?: number;
  tiltZ?: number;
};

export type PlanetConfig = {
  name: string;
  radius: number;
  orbitRadius: number;
  orbitPhase: number;
  orbitSpeed: number;
  rotationSpeed: number;
  color: string;
  emissive?: string;
  roughness?: number;
  metalness?: number;
  ring?: RingConfig;
};

export const SUN_RADIUS = 4.5;

export const PLANETS: PlanetConfig[] = [
  {
    name: 'Mercury',
    radius: 0.7,
    orbitRadius: 8,
    orbitPhase: 0.4,
    orbitSpeed: 1.4,
    rotationSpeed: 0.8,
    color: '#c9b6a4',
    roughness: 0.9
  },
  {
    name: 'Venus',
    radius: 1.05,
    orbitRadius: 11,
    orbitPhase: 2.2,
    orbitSpeed: 1.1,
    rotationSpeed: 0.35,
    color: '#d6b37b',
    roughness: 0.85
  },
  {
    name: 'Earth',
    radius: 1.15,
    orbitRadius: 14.5,
    orbitPhase: 4.1,
    orbitSpeed: 0.95,
    rotationSpeed: 1.8,
    color: '#4ea1ff',
    emissive: '#0b1836',
    roughness: 0.65
  },
  {
    name: 'Mars',
    radius: 0.9,
    orbitRadius: 18.5,
    orbitPhase: 1.5,
    orbitSpeed: 0.8,
    rotationSpeed: 1.4,
    color: '#d26a4b',
    roughness: 0.8
  },
  {
    name: 'Jupiter',
    radius: 2.7,
    orbitRadius: 25.5,
    orbitPhase: 5.4,
    orbitSpeed: 0.45,
    rotationSpeed: 2.3,
    color: '#cfa37b',
    roughness: 0.75
  },
  {
    name: 'Saturn',
    radius: 2.35,
    orbitRadius: 33,
    orbitPhase: 3.3,
    orbitSpeed: 0.32,
    rotationSpeed: 2.05,
    color: '#d8c28f',
    roughness: 0.72,
    ring: {
      innerRadius: 3.05,
      outerRadius: 4.75,
      color: '#d7c5a2',
      tiltX: Math.PI * 0.42,
      tiltZ: Math.PI * 0.08
    }
  },
  {
    name: 'Uranus',
    radius: 1.7,
    orbitRadius: 40.5,
    orbitPhase: 0.95,
    orbitSpeed: 0.22,
    rotationSpeed: 1.75,
    color: '#8be0e8',
    roughness: 0.6
  },
  {
    name: 'Neptune',
    radius: 1.65,
    orbitRadius: 48,
    orbitPhase: 4.95,
    orbitSpeed: 0.17,
    rotationSpeed: 1.65,
    color: '#4676ff',
    emissive: '#0a1444',
    roughness: 0.58
  }
];
