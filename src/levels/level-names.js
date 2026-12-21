/**
 * @file English fallback names for campaign levels 1..200.
 *
 * Shared between the level generators and the lazy-loaded English locale
 * (`src/ui/locales/en.js`) so importing campaign levels never pulls the full
 * English UI dictionary into the initial entry chunk.
 */
export const EN_LEVEL_NAMES = {
  1: 'Sunny Start', 2: 'Crossroads Camp', 3: 'Pincer Cove', 4: 'Four Corners', 5: 'Two Fronts',
  6: 'Webble Wood', 7: 'Tower Town', 8: 'Giggle Gap', 9: 'Acorn Alley', 10: 'The Big Push',
  11: 'Bramble Bridge', 12: 'Ring-a-Ding Road', 13: 'Starlight Star', 14: 'Twin Towers', 15: 'Fortress Fun',
  16: 'Double Bridge', 17: 'Snail Spiral', 18: 'Three Color Picnic', 19: 'Mega Web', 20: 'The Big Challenge',
  21: 'Zigzag Zoom', 22: 'Diamond Cove', 23: 'Crosswalk Crossing', 24: 'Hourglass Hideaway', 25: 'Twin Bridges',
  26: 'Color Carnival', 27: 'Big Ring', 28: 'Star Power', 29: 'Marmalade Maze', 30: 'Bumblebee Gate',
  31: 'Four Color Fiesta', 32: 'Silly Snake', 33: 'Funnel Forest', 34: 'Island Hop', 35: 'Crown Castle',
  36: 'Double Star', 37: 'Lollipop Labyrinth', 38: 'Triple Trouble', 39: 'Mega Ring', 40: 'The Grand Picnic',
  41: 'Gentle Crown Bay', 42: 'Breezy Spiral Isle', 43: 'Breezy Loop Field', 44: 'Happy Rhombus Field', 45: 'Gentle Zig Lane',
  46: 'Breezy Labyrinth Park', 47: 'Breezy Crab Park', 48: 'Sunny Web Forest', 49: 'Happy Sparkle Park', 50: 'Merry Serpent Isle',
  51: 'Breezy Lattice Garden', 52: 'Gentle Crossing Wood', 53: 'Breezy Spiral Cove', 54: 'Cuddly Net Meadow', 55: 'Sunny Crab Forest',
  56: 'Merry Zigzag Forest', 57: 'Cuddly Crossing Wood', 58: 'Merry Rhombus Meadow', 59: 'Sunny Maze Field', 60: 'Merry Crown Cove',
  61: 'Bright Zigzag Bay', 62: 'Clever Gem Wood', 63: 'Jolly Bridge Hill', 64: 'Brave Grid Hill', 65: 'Jolly Circle Forest',
  66: 'Swift Crown Hill', 67: 'Lucky Serpent Hill', 68: 'Lucky Star Cove', 69: 'Brave Corkscrew Forest', 70: 'Lucky Claw Lane',
  71: 'Brave Maze Garden', 72: 'Bright Net Lane', 73: 'Jolly Puzzle Wood', 74: 'Clever Snake Hill', 75: 'Lucky Lattice Hill',
  76: 'Clever Claw Forest', 77: 'Bright Diamond Garden', 78: 'Brave Corkscrew Bay', 79: 'Clever Circle Lane', 80: 'Brave Span Forest',
  81: 'Mighty Corkscrew Garden', 82: 'Crafty Serpent Field', 83: 'Nifty Crown Park', 84: 'Daring Pincer Lane', 85: 'Bold Net Cove',
  86: 'Bold Labyrinth Hill', 87: 'Tricky Sparkle Cove', 88: 'Crafty Ring Garden', 89: 'Nifty Diamond Isle', 90: 'Crafty Lattice Meadow',
  91: 'Bold Span Field', 92: 'Daring Zag Isle', 93: 'Bold Net Garden', 94: 'Mighty Diamond Field', 95: 'Bold Ring Park',
  96: 'Nifty Spiral Wood', 97: 'Crafty Span Meadow', 98: 'Daring Zig Park', 99: 'Daring Lattice Garden', 100: 'Tricky Maze Lane',
  101: 'Supreme Gem Park', 102: 'Grand Web Meadow', 103: 'Supreme Span Cove', 104: 'Legendary Corkscrew Wood', 105: 'Fierce Grid Bay',
  106: 'Legendary Zigzag Hill', 107: 'Royal Circle Hill', 108: 'Supreme Crab Forest', 109: 'Legendary Tiara Isle', 110: 'Fierce Worm Grove',
  111: 'Grand Maze Wood', 112: 'Legendary Star Hill', 113: 'Supreme Sparkle Forest', 114: 'Epic Circle Garden', 115: 'Royal Lattice Garden',
  116: 'Fierce Worm Cove', 117: 'Epic Maze Lane', 118: 'Fierce Claw Hill', 119: 'Epic Diamond Bay', 120: 'Grand Web Field',
  121: 'Timber Bay 121', 122: 'Timber Isle 122', 123: 'Timber Wood 123', 124: 'Timber Hill 124', 125: 'Arch Vale 125', 126: 'Arch Garden 126', 127: 'Arch Coast 127', 128: 'Arch Lane 128', 129: 'River Gate 129', 130: 'River Bend 130',
  131: 'River Peak 131', 132: 'River Meadow 132', 133: 'Plank Cove 133', 134: 'Plank Park 134', 135: 'Plank Ridge 135', 136: 'Plank Camp 136', 137: 'Bridge Trail 137', 138: 'Bridge Field 138', 139: 'Bridge Cliff 139', 140: 'Bridge Court 140',
  141: 'Deep Bay 141', 142: 'Deep Isle 142', 143: 'Deep Wood 143', 144: 'Deep Hill 144', 145: 'Secret Vale 145', 146: 'Secret Garden 146', 147: 'Secret Coast 147', 148: 'Secret Lane 148', 149: 'Lantern Gate 149', 150: 'Lantern Bend 150',
  151: 'Lantern Peak 151', 152: 'Lantern Meadow 152', 153: 'Stone Cove 153', 154: 'Stone Park 154', 155: 'Stone Ridge 155', 156: 'Stone Camp 156', 157: 'Flank Trail 157', 158: 'Flank Field 158', 159: 'Flank Cliff 159', 160: 'Flank Court 160',
  161: 'Cloud Bay 161', 162: 'Cloud Isle 162', 163: 'Cloud Wood 163', 164: 'Cloud Hill 164', 165: 'Sky Vale 165', 166: 'Sky Garden 166', 167: 'Sky Coast 167', 168: 'Sky Lane 168', 169: 'Balloon Gate 169', 170: 'Balloon Bend 170',
  171: 'Balloon Peak 171', 172: 'Balloon Meadow 172', 173: 'Breeze Cove 173', 174: 'Breeze Park 174', 175: 'Breeze Ridge 175', 176: 'Breeze Camp 176', 177: 'Drift Trail 177', 178: 'Drift Field 178', 179: 'Drift Cliff 179', 180: 'Drift Court 180',
  181: 'Grand Bay 181', 182: 'Grand Isle 182', 183: 'Grand Wood 183', 184: 'Grand Hill 184', 185: 'Master Vale 185', 186: 'Master Garden 186', 187: 'Master Coast 187', 188: 'Master Lane 188', 189: 'Crown Gate 189', 190: 'Crown Bend 190',
  191: 'Crown Peak 191', 192: 'Crown Meadow 192', 193: 'Star Cove 193', 194: 'Star Park 194', 195: 'Star Ridge 195', 196: 'Star Camp 196', 197: 'Final Trail 197', 198: 'Final Field 198', 199: 'Final Cliff 199', 200: 'Final Court 200',
};
