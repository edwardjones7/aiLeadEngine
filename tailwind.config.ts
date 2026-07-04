import type { Config } from "tailwindcss";

// Elenos brand: purple-on-black (accent #a200ff), dark surfaces, light type.
// The app was authored light-mode with hardcoded gray/blue utilities, so the
// palettes below invert those scales in place: `gray` runs dark→light
// (bg tints → text tones), `blue` is the brand purple ramp, and the status
// families get dark chip backgrounds (50/100) with bright readable text
// (600–800). Component code keeps its original class names.
const config: Config = {
    darkMode: ["class"],
    content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
  	extend: {
  		colors: {
  			surface: '#0d0916',
  			gray: {
  				'50': '#14101f',
  				'100': '#1b1529',
  				'200': '#2a2140',
  				'300': '#3a2f55',
  				'400': '#8d84a6',
  				'500': '#9f96b8',
  				'600': '#b3abc9',
  				'700': '#cfc9de',
  				'800': '#e6e2f0',
  				'900': '#f5f3fa',
  				'950': '#fbfaff'
  			},
  			blue: {
  				'50': '#221036',
  				'100': '#2b1545',
  				'200': '#3d1e61',
  				'300': '#54308a',
  				'400': '#9d4edd',
  				'500': '#b654ff',
  				'600': '#ae2bff',
  				'700': '#9600ea',
  				'800': '#d9a6ff',
  				'900': '#ecd9ff'
  			},
  			indigo: {
  				'50': '#221036',
  				'100': '#2b1545',
  				'200': '#3d1e61',
  				'300': '#54308a',
  				'400': '#9d4edd',
  				'500': '#b654ff',
  				'600': '#ae2bff',
  				'700': '#9600ea'
  			},
  			sky: {
  				'50': '#221036',
  				'200': '#3d1e61',
  				'600': '#b654ff'
  			},
  			violet: {
  				'500': '#b654ff',
  				'600': '#c07aff'
  			},
  			cyan: {
  				'50': '#0a2530',
  				'400': '#38cae0',
  				'500': '#22b8d4',
  				'600': '#53d6ea',
  				'700': '#8ae4f2'
  			},
  			rose: {
  				'50': '#2a1013',
  				'200': '#5a2027',
  				'700': '#f88b8b'
  			},
  			pink: {
  				'50': '#2d0f24',
  				'200': '#5c2049',
  				'700': '#f689c9'
  			},
  			slate: {
  				'500': '#9f96b8',
  				'600': '#b3abc9'
  			},
  			purple: {
  				'50': '#221036',
  				'100': '#2b1545',
  				'200': '#3d1e61',
  				'500': '#b654ff',
  				'600': '#c07aff',
  				'700': '#d0a0ff',
  				'800': '#e2c4ff'
  			},
  			green: {
  				'50': '#0c231a',
  				'100': '#123425',
  				'200': '#1d4d36',
  				'600': '#3ddc97',
  				'700': '#6ee7b7',
  				'800': '#a7f3d0'
  			},
  			emerald: {
  				'50': '#0c231a',
  				'100': '#123425',
  				'200': '#1d4d36',
  				'600': '#3ddc97',
  				'700': '#6ee7b7',
  				'800': '#a7f3d0'
  			},
  			red: {
  				'50': '#2a1013',
  				'100': '#3b161b',
  				'200': '#5a2027',
  				'600': '#f26363',
  				'700': '#f88b8b',
  				'800': '#fecaca'
  			},
  			amber: {
  				'50': '#2a2008',
  				'100': '#3a2d0c',
  				'200': '#574311',
  				'600': '#f0b13c',
  				'700': '#f6c65e',
  				'800': '#fde68a'
  			},
  			yellow: {
  				'50': '#2a2008',
  				'100': '#3a2d0c',
  				'200': '#574311',
  				'600': '#f0b13c',
  				'700': '#f6c65e',
  				'800': '#fde68a'
  			},
  			orange: {
  				'50': '#2b1a0b',
  				'100': '#3c240f',
  				'200': '#5b3717',
  				'600': '#f59a4b',
  				'700': '#f9b26e',
  				'800': '#fed7aa'
  			},
  			background: 'hsl(var(--background))',
  			foreground: 'hsl(var(--foreground))',
  			card: {
  				DEFAULT: 'hsl(var(--card))',
  				foreground: 'hsl(var(--card-foreground))'
  			},
  			popover: {
  				DEFAULT: 'hsl(var(--popover))',
  				foreground: 'hsl(var(--popover-foreground))'
  			},
  			primary: {
  				DEFAULT: 'hsl(var(--primary))',
  				foreground: 'hsl(var(--primary-foreground))'
  			},
  			secondary: {
  				DEFAULT: 'hsl(var(--secondary))',
  				foreground: 'hsl(var(--secondary-foreground))'
  			},
  			muted: {
  				DEFAULT: 'hsl(var(--muted))',
  				foreground: 'hsl(var(--muted-foreground))'
  			},
  			accent: {
  				DEFAULT: 'hsl(var(--accent))',
  				foreground: 'hsl(var(--accent-foreground))'
  			},
  			destructive: {
  				DEFAULT: 'hsl(var(--destructive))',
  				foreground: 'hsl(var(--destructive-foreground))'
  			},
  			border: 'hsl(var(--border))',
  			input: 'hsl(var(--input))',
  			ring: 'hsl(var(--ring))',
  			chart: {
  				'1': 'hsl(var(--chart-1))',
  				'2': 'hsl(var(--chart-2))',
  				'3': 'hsl(var(--chart-3))',
  				'4': 'hsl(var(--chart-4))',
  				'5': 'hsl(var(--chart-5))'
  			}
  		},
  		fontFamily: {
  			sans: ['var(--font-barlow)', 'Helvetica', 'Arial', 'sans-serif'],
  			serif: ['var(--font-fraunces)', 'Georgia', 'serif'],
  			mono: ['var(--font-jetbrains-mono)', 'ui-monospace', 'monospace']
  		},
  		borderRadius: {
  			lg: 'var(--radius)',
  			md: 'calc(var(--radius) - 2px)',
  			sm: 'calc(var(--radius) - 4px)'
  		}
  	}
  },
  plugins: [require("tailwindcss-animate")],
};
export default config;
