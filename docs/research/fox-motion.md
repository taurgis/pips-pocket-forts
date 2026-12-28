# How a real fox moves, and how animators show one

For Pip's figure. Everything here comes from written sources, not from films or photos that we measured ourselves. Where only dogs were measured, that is said.

## What real foxes do
| Movement | What is known | What Pip does with it |
| --- | --- | --- |
| Leap for a mouse | Heard something: head and tail up, ears forward, still. Then he gathers, rears on his hind legs and jumps at about 40 degrees; the front paws usually land first and the tail balances ([Wildlife Online](https://www.wildlifeonline.me.uk/animals/article/red-fox-diet-hunting-strategies-behaviour)). Some 50 to 60 cm high, head first, 2 to 4 m/s ([study of the dive into snow](https://pmc.ncbi.nlm.nih.gov/articles/PMC11087747)). His head cocks from side to side before it ([study of the direction of the leap](https://pmc.ncbi.nlm.nih.gov/articles/PMC3097881)) | Gathers with his ears forward, pushes off with his hind legs last on the floor, body along the curve of the leap, front paws down first and one after the other, tail up as he comes down |
| Glad, playing | Bow with the chest low and the rump high, mouth a little open, short shakes of the head, ears to the sides, tail in a curve ([Wildlife Online](https://www.wildlifeonline.me.uk/animals/article/red-fox-behaviour-fox-body-language)). Cubs wag, body low ([Discover Wildlife](https://www.discoverwildlife.com/animal-facts/mammals/understand-fox-behaviour)) | Cheering is two pounces with a play bow after each. He turns his flank to the child for it and keeps looking at it, because from the front both are hidden behind his head. He no longer claps or begs |
| Sorry | Low, ears flat, tail curled ([Wildlife Online](https://wildlifeonline.me.uk/animals/article/red-fox-behaviour-communication)) | Ears down, head low, a paw before his nose |
| Trot | The hind paw lands in the print of the front paw ([Wilderness College](https://www.wildernesscollege.com/fox-tracks.html)); low body, very flat arc ([notes on the side trot](https://toknowtheland.com/blog/a-side-trot-on-my-driveway)) | Diagonal pairs, steady head, little bounce |
| Front leg | In dogs it turns about the shoulder blade, not the shoulder joint ([327 dogs filmed with X-rays](https://phys.org/news/2011-05-dogs-motion.pdf)) | The shoulder goes along with the paw a little |
| Swimming | Of dogs, filmed under water: a leg sweeps down and back stretched out and comes forward tucked against the body. It looks like a trot, but the diagonal pairs do not go exactly together ([Science News](https://www.sciencenews.org/article/dog-paddle-science-debunks-notion-underwater-trot), [ScienceDaily](https://www.sciencedaily.com/releases/2014/01/140105102502.htm); eight dogs, a talk at a conference). For foxes nothing measured was found | Under water he cheers by swimming a small round: paws under his chest, the hind paw a little after the front paw of the other side, slower than a dog paddles |
| Getting up from sitting | In dogs 1.14 s, hip first, then knee, then ankle ([study](https://pmc.ncbi.nlm.nih.gov/articles/PMC6250835)) | Rump first, then the rest |
| Shaking wet fur | On four legs; an animal of his size about 5 to 6 times a second, and the skin moves about three times as far as the spine ([study](https://pmc.ncbi.nlm.nih.gov/articles/PMC3481573)) | He stands up for it, and it runs from his head to his tail |

## What animators do
- Hips, chest and head are three balls that bounce one after the other; the tail comes last. No straight lines and no full stop at every pose ([Game Developer](https://gamedeveloper.com/art/animating-four-legged-beasts)). The hips bounce more than the chest, and the spine turns against the legs ([AnimSchool](https://blog.animschool.edu/?p=1094)).
- In a trot the hind paws land a moment before the front ones, and a wagging tail takes the rump along ([Animuppetry 1](https://animuppetry.blogspot.com/2013/01/animating-dogs-part-1-anatomy-and-some.html), [2](https://animuppetry.blogspot.com/2013/01/animating-dogs-part-ii-more-gaits-and.html)).
- Zootopia started from real foxes: "animals move toward food, humans bring food to mouth" ([interview](https://whiskynsunshine.com/disney-zootopia-interview-animators-renato-dos-anjos-chad-sellers)).
- The fox of The Wild Robot stays mostly on four legs; gestures of a human are for chosen moments, with bent wrists ([Creative Bloq](https://www.creativebloq.com/3d/3d-animation/creating-the-artisan-aesthetic-for-the-wild-robot)), and is only human from the head up ([Animation Magazine](https://animationmagazine.net/?p=3256900)).

## Rules for Pip that follow
1. A paw on the floor stays where it is. When it has to be elsewhere it takes a step: up, forward, straight down, one of a pair after the other.
2. Two paws never do the same at the same moment.
3. He never stops at a pose on the way through a movement, and what hangs behind comes later: rump, chest, head, ears, tail.
4. His feelings are in his ears, tail, back and mouth. A paw is a paw: he puts it out before him with a bent wrist, he does not wave it beside his head.
5. A wrist folds when the paw leaves the floor. No leg is drawn out to reach something.
6. In calm motion he goes to one still pose and stays there.

## Not known, not checked
How high a fox lifts its rump in a bow, and the timing of a leap in fractions of a second, were not found for foxes. Those numbers were set by eye.

## In this game

Since December 2026 Pip is the 3D fox of pips-engine here too, and his movements come from there. The first table is what he does. The flat drawing below is gone; what it taught is kept.

### Until then: a flat drawing

Pip's drawing here was seen from the front only (`#pip-fox` in `index.html`), and moved by CSS transforms (`src/ui/features/pip-motion-css.js`). The rows above were followed as far as a flat drawing allows:

| Movement | How it is done |
| --- | --- |
| Leap | He gathers low and wide, ears pricked, then goes over a curve to one side, leaning along it, and back again. The front paws reach down and land one after the other |
| Bow | Seen from the front: chest and head low, paws forward and apart, a rump that is hidden behind his head until then comes up, with the tail high and swinging |
| Greeting | Ears out, mouth open, a wriggling back, and one paw lifted beside his chest with a bent wrist that pats twice |
| Hint | Nose up to the board, both ears forward, one paw held up beside his chest |
| Oops | Small start, head low, ears flat, a paw against his cheek (nose and mouth stay in sight), tail round; eyes open again after 0.8 s |
| Thinking | The head cocks from side to side, the ears first |

The lifted paw is a front leg drawn only while it is off the floor. It stands free of the scarf and the face: dark on dark, a child reads no paw there. The timings were set by eye and lean to the slow side. Checked in Chromium only, not on an iPad or in Safari.
