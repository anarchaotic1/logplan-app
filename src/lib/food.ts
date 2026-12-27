/** Food on a plate, in single thin lines, drawn in a 64 by 64 field. The words of a meal choose the picture; no match gives the covered dish. */
const cake = (x: number, y: number) => `M${x - 8} ${y}c0-4.5 3.5-7 8-7s8 2.5 8 7c0 2-3.5 3.2-8 3.2s-8-1.2-8-3.2z`;
const round = (x: number, y: number, r: number) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
const BOWL = 'M17 33h30c0 8-6 13-11.5 13h-7C23 46 17 41 17 33z', STEAM = 'M28 26c-2.5-2.5 2.5-4.5 0-7M36 26c-2.5-2.5 2.5-4.5 0-7';
/** Words that name it, the tinted shape, and the lines on top. The first match wins. */
export const FOOD: Record<string, [RegExp, string, string]> = {
  idli: [/idli|vada|momo|dumpling/, 'M16 38c0-4.5 3.5-7 8-7s8 2.5 8 7c0 2-3.5 3.2-8 3.2s-8-1.2-8-3.2zM33 38c0-4.5 3.5-7 8-7s8 2.5 8 7c0 2-3.5 3.2-8 3.2s-8-1.2-8-3.2zM24.5 27c0-4.5 3.5-7 8-7s8 2.5 8 7c0 2-3.5 3.2-8 3.2s-8-1.2-8-3.2z', ''],
  dosa: [/dosa|roll|wrap|burrito|pancake|crepe/, 'M17.5 40.5L41 20.5c2.5-2 6-1.5 7.5 1s.7 5-1.5 6.8L23.5 47.5c-2.5 2-6 1.7-7.5-.6s-.7-4.6 1.5-6.4z', 'M41 20.5c-2 2.5 0 6 4 4.5'],
  thali: [/thali|meals|buffet/, 'M22 19h20a7 7 0 0 1 7 7v12a7 7 0 0 1-7 7H22a7 7 0 0 1-7-7V26a7 7 0 0 1 7-7z', 'M15 31h34M26.5 19v12M37.5 19v12'],
  roti: [/roti|chapati|paratha|naan|phulka|tortilla/, 'M17.5 32a14.5 14.5 0 1 0 29 0a14.5 14.5 0 1 0 -29 0', 'M20.5 41C24 31 33 23.5 44.5 24.5M34 36h.01M39 31.5h.01M31 41h.01'],
  rice: [/rice|pulao|biryani|poha|upma|khichdi|curd/, 'M19.5 33a12.5 11 0 0 1 25 0z', 'M17 33h30c0 8-6 13-11.5 13h-7C23 46 17 41 17 33z'],
  soup: [/soup|dal|sambar|rasam|curry|stew|oat|porridge|cereal/, 'M17 33h30c0 8-6 13-11.5 13h-7C23 46 17 41 17 33z', 'M28 26c-2.5-2.5 2.5-4.5 0-7M36 26c-2.5-2.5 2.5-4.5 0-7'],
  noodles: [/noodle|pasta|spaghetti|maggi|ramen/, 'M17 33h30c0 8-6 13-11.5 13h-7C23 46 17 41 17 33z', 'M22 33c0-5 4-5 4 0c0-5 4-5 4 0c0-5 4-5 4 0c0-5 4-5 4 0M35 27L46 16M40 27.5L49 20'],
  salad: [/salad|greens|leaf|spinach|veg\b|vegetable|sabzi|broccoli/, 'M19.5 44.5C16 29 26 19 45.5 18.5 46 37 36 48 19.5 44.5z', 'M19.5 44.5L36 28M27 37v-7M27 37h7.5'],
  egg: [/egg|omelet/, 'M22 24c4-7 12-7 16-3s9 5 9 12-6 5-9 9-10 6-15 2-8-12-1-20z', 'M26.5 31.5a5.5 5.5 0 1 0 11 0a5.5 5.5 0 1 0 -11 0'],
  toast: [/toast|bread|sandwich|burger|bun/, 'M20 29.5c-4-1.5-3.5-10.5 4-10.5h16c7.5 0 8 9 4 10.5V43a2.5 2.5 0 0 1-2.5 2.5h-19A2.5 2.5 0 0 1 20 43z', 'M26 36h12'],
  pizza: [/pizza|slice|pie/, 'M18 23c9-5.5 19-5.5 28 0L32 48z', 'M20 27c8-4 16-4 24 0M29 33h.01M35 34.5h.01M32 40h.01'],
  banana: [/banana|plantain/, 'M19 21.5c-.5 15 8.5 24.5 24.5 24 3-.1 3.5-3.2 1-4.2C33.5 37.5 27 31.5 24 20.5c-.8-2.8-4.9-2-5 1z', ''],
  fruit: [/fruit|apple|mango|orange|berr|grape|melon|papaya|smoothie/, 'M32 26.5c-3-4.5-14-3.5-14 7.5 0 6.5 5 13 9.5 13 2 0 2.5-1 4.5-1s2.5 1 4.5 1c4.5 0 9.5-6.5 9.5-13 0-11-11-12-14-7.5z', 'M32 26.5c0-4 1.5-7 5-8.5'],
  nuts: [/nut|almond|cashew|snack|chips|biscuit|cookie|mixture/, 'M24 40c-6-4-6-13 0-17 6 4 6 13 0 17zM41 42c-7.5 0-11-5-10-12 7.5 0 11 5 10 12z', 'M24 27v8M35 34l3 4'],
  tea: [/tea|chai|coffee|milk|lassi|juice/, 'M19 28h22v8.5a9 9 0 0 1-9 9h-4a9 9 0 0 1-9-9z', 'M41 31h2.5a4.5 4.5 0 0 1 0 9H41M27 23c-2-2 2-3.5 0-5.5M33 23c-2-2 2-3.5 0-5.5'],
  dish: [/^$/, 'M17 41a15 15 0 0 1 30 0z', 'M14.5 45h35M32 26v-2.5'],
};
export const foodOf = (name: string) => { const n = name.toLowerCase(); return Object.keys(FOOD).find((k) => FOOD[k][0].test(n)) ?? 'dish'; };
