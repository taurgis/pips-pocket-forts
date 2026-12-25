// How Pip moves, after how a fox moves (docs/research/fox-motion.md). Only transforms and opacity, all
// in the drawing's own units (#pip-fox in index.html). Every movement hangs on data-pip (the mood), and
// no two little movements share a period. The rules it keeps:
// - a paw on the floor stays there; a lifted paw goes before him with a bent wrist, never beside his head
// - the two front paws never do the same at the same moment
// - ears lead, the head follows, the tail comes last
// - his feelings are in his ears, tail, back and mouth

const NEUTRAL = 'translate(0, 0) rotate(0deg) scale(1, 1)';
const at = (x, y, r = 0, sx = 1, sy = 1) => `transform: translate(${x}px, ${y}px) rotate(${r}deg) scale(${sx}, ${sy});`;

export const PIP_MOTION_CSS = `
.pip-avatar.pip-live, .loading-pip { overflow: visible; }
.pip-avatar.pip-live { animation: none; filter: none; }
.pip-avatar.pip-live.pip-tired { filter: saturate(.7); }
.pip-live .pip-all, .pip-live .pip-body { transform-origin: 60px 110px; }
.pip-live .pip-floor { transform-origin: 60px 115px; }
.pip-live .pip-neck, .pip-live .pip-head { transform-origin: 60px 90px; }
.pip-live .pip-ear-l { transform-origin: 38px 34px; }
.pip-live .pip-ear-r { transform-origin: 82px 34px; }
.pip-live .pip-tail, .pip-live .pip-wag { transform-origin: 84px 88px; }
.pip-live .pip-flap { transform-origin: 80px 99px; }
.pip-live .pip-eyes { transform-origin: 60px 52px; }
.pip-live .pip-mouth { transform-origin: 60px 79px; }
.pip-live .pip-foot-l { transform-origin: 46px 110px; }
.pip-live .pip-foot-r { transform-origin: 73px 110px; }
.pip-live .pip-leg { transform-origin: 0 0; }
.pip-live .pip-wrist { transform-origin: 0 8px; }

/* Waiting: breathing from the ground up, then the head, then the tail. The ears turn before the head
   does, the eyes before that. */
.pip-live .pip-body { animation: pip-breathe 3.6s ease-in-out infinite; }
.pip-live .pip-neck { animation: pip-neck 3.6s ease-in-out .28s infinite; }
.pip-live .pip-tail { animation: pip-follow 3.6s ease-in-out .55s infinite; }
.pip-live .pip-wag { animation: pip-swish 5.9s ease-in-out infinite; }
.pip-live .pip-flap { animation: pip-flap 3.6s ease-in-out .5s infinite; }
.pip-live .pip-look { animation: pip-look-eyes 11.3s ease-in-out infinite; }
.pip-live .pip-head { animation: pip-look-head 11.3s ease-in-out infinite; }
.pip-live .pip-eyes { animation: pip-blink 4.7s linear infinite; }
.pip-live .pip-ear-l { animation: pip-look-ear-l 11.3s ease-in-out infinite; }
.pip-live .pip-ear-r { animation: pip-look-ear-r 11.3s ease-in-out infinite; }
@keyframes pip-breathe { 0%, 100% { transform: scale(1, 1); } 50% { transform: scale(1.015, 1.035); } }
@keyframes pip-neck { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-1.8px); } }
@keyframes pip-follow { 0%, 100% { transform: rotate(0deg); } 50% { transform: rotate(-4deg); } }
@keyframes pip-swish { 0%, 52%, 100% { transform: rotate(0deg); } 61% { transform: rotate(-13deg); } 71% { transform: rotate(6deg); } 81% { transform: rotate(-8deg); } 90% { transform: rotate(2deg); } }
@keyframes pip-look-head { 0%, 38%, 100% { transform: rotate(0deg); } 45%, 56% { transform: rotate(6deg); } 66%, 74% { transform: rotate(-4deg); } 82% { transform: rotate(0deg); } }
@keyframes pip-look-eyes { 0%, 36%, 100% { transform: translate(0, 0); } 38%, 56% { transform: translate(3px, -1px); } 59%, 72% { transform: translate(-3px, 0); } 76% { transform: translate(0, 0); } }
@keyframes pip-look-ear-l { 0%, 19%, 25%, 58%, 100% { transform: rotate(0deg) scale(1, 1); } 21% { transform: rotate(-12deg) scale(1, 1.06); } 40%, 54% { transform: rotate(6deg) scale(.9, 1); } 62%, 72% { transform: rotate(-7deg) scale(1, 1.08); } 80% { transform: rotate(0deg) scale(1, 1); } }
@keyframes pip-look-ear-r { 0%, 34%, 58%, 100% { transform: rotate(0deg) scale(1, 1); } 40%, 54% { transform: rotate(8deg) scale(1, 1.08); } 62%, 72% { transform: rotate(-6deg) scale(.9, 1); } 80% { transform: rotate(0deg) scale(1, 1); } }
@keyframes pip-blink { 0%, 93%, 97%, 100% { transform: scaleY(1); } 95% { transform: scaleY(.1); } }
@keyframes pip-flap { 0%, 100% { transform: rotate(0deg); } 50% { transform: rotate(9deg); } }

/* A new line in the speech bubble: his mouth moves with it. */
.pip-live[data-talk] .pip-mouth { animation: pip-talk 1.1s ease-in-out 1; }
@keyframes pip-talk { 0%, 26%, 52%, 78%, 100% { opacity: 0; transform: scale(.4); } 13%, 39%, 65% { opacity: 1; transform: scale(1); } 88% { opacity: 1; transform: scale(.7); } }

/* Greeting, as a fox greets: ears out, mouth open, his whole back wriggling, and one paw up before
   him that pats twice. Nothing waves beside his head. */
.pip-live[data-pip="wave"] .pip-all { animation: pip-wriggle 8s ease-in-out .25s infinite; }
.pip-live[data-pip="wave"] .pip-head { animation: pip-hello-head 8s ease-in-out .25s infinite; }
.pip-live[data-pip="wave"] .pip-ear-l { animation: pip-hello-ear-l 8s ease-in-out .15s infinite; }
.pip-live[data-pip="wave"] .pip-ear-r { animation: pip-hello-ear-r 8s ease-in-out .15s infinite; }
.pip-live[data-pip="wave"] .pip-wag { animation: pip-hello-tail 8s ease-in-out .42s infinite; }
.pip-live[data-pip="wave"] .pip-mouth { animation: pip-hello-mouth 8s ease-in-out .25s infinite; }
.pip-live[data-pip="wave"] .pip-foot-l { animation: pip-pat-foot 8s linear .25s infinite; }
.pip-live[data-pip="wave"] .pip-leg-a { animation: pip-pat-leg 8s ease-in-out .25s infinite; }
.pip-live[data-pip="wave"] .pip-leg-a .pip-wrist { animation: pip-pat-wrist 8s ease-in-out .25s infinite; }
@keyframes pip-wriggle { 0%, 34%, 100% { transform: rotate(0deg); } 6% { transform: rotate(2.6deg); } 11% { transform: rotate(-2.6deg); } 16% { transform: rotate(2.6deg); } 21% { transform: rotate(-2.2deg); } 26% { transform: rotate(1.4deg); } }
@keyframes pip-hello-head { 0%, 36%, 100% { transform: rotate(0deg); } 7% { transform: rotate(7deg) translateY(1px); } 14% { transform: rotate(4deg) translateY(0); } 22%, 28% { transform: rotate(8deg) translateY(1px); } }
@keyframes pip-hello-ear-l { 0%, 34%, 100% { transform: rotate(0deg); } 4%, 27% { transform: rotate(-19deg); } 14% { transform: rotate(-24deg); } }
@keyframes pip-hello-ear-r { 0%, 34%, 100% { transform: rotate(0deg); } 5%, 27% { transform: rotate(19deg); } 17% { transform: rotate(25deg); } }
@keyframes pip-hello-tail { 0%, 36%, 100% { transform: rotate(0deg); } 5% { transform: rotate(-26deg); } 10% { transform: rotate(10deg); } 15% { transform: rotate(-26deg); } 20% { transform: rotate(10deg); } 25% { transform: rotate(-22deg); } 30% { transform: rotate(4deg); } }
@keyframes pip-hello-mouth { 0%, 4%, 33%, 100% { opacity: 0; } 8%, 29% { opacity: 1; } }
@keyframes pip-pat-foot { 0%, 3.9%, 31%, 100% { opacity: 1; } 4%, 30.9% { opacity: 0; } }
@keyframes pip-pat-leg { 0%, 3.9% { opacity: 0; transform: translate(0, 0) rotate(0deg); } 4% { opacity: 1; transform: translate(0, 0) rotate(0deg); } 9%, 17% { opacity: 1; transform: translate(-13px, -6px) rotate(112deg); } 13%, 21% { opacity: 1; transform: translate(-12px, -3px) rotate(92deg); } 25%, 27% { opacity: 1; transform: translate(-13px, -6px) rotate(112deg); } 30.9% { opacity: 1; transform: translate(0, 0) rotate(0deg); } 31%, 100% { opacity: 0; transform: translate(0, 0) rotate(0deg); } }
@keyframes pip-pat-wrist { 0%, 4%, 31%, 100% { transform: rotate(0deg); } 9%, 17%, 26% { transform: rotate(-80deg); } 13%, 21% { transform: rotate(-52deg); } }

/* Cheering: two pounces, each with a play bow after it. He gathers low and long, pushes off, goes
   over a curve and lands front paws first, one after the other. Seen from the front, the bow is his
   chest low, head on the floor side, tail high and swinging. 6.4 s, the first pounce and bow in 2.3 s. */
.pip-live[data-pip="cheer"] .pip-all { animation: pip-pounce 6.4s linear .1s infinite; }
.pip-live[data-pip="cheer"] .pip-floor { animation: pip-pounce-floor 6.4s linear .1s infinite; }
.pip-live[data-pip="cheer"] .pip-body { animation: pip-bow-body 6.4s ease-in-out .1s infinite; }
.pip-live[data-pip="cheer"] .pip-neck { animation: pip-bow-neck 6.4s ease-in-out .16s infinite; }
.pip-live[data-pip="cheer"] .pip-head { animation: pip-bow-head 6.4s ease-in-out .16s infinite; }
.pip-live[data-pip="cheer"] .pip-ear-l { animation: pip-bow-ear-l 6.4s ease-in-out 0s infinite; }
.pip-live[data-pip="cheer"] .pip-ear-r { animation: pip-bow-ear-r 6.4s ease-in-out .04s infinite; }
.pip-live[data-pip="cheer"] .pip-scarf { animation: pip-bow-scarf 6.4s ease-in-out .13s infinite; }
.pip-live[data-pip="cheer"] .pip-hind { animation: pip-bow-hind 6.4s ease-in-out .2s infinite; }
.pip-live[data-pip="cheer"] .pip-tail { animation: pip-pounce-tail 6.4s ease-in-out .24s infinite; }
.pip-live[data-pip="cheer"] .pip-wag { animation: pip-bow-wag 6.4s ease-in-out .24s infinite; }
.pip-live[data-pip="cheer"] .pip-foot-l { animation: pip-reach-l 6.4s linear .1s infinite; }
.pip-live[data-pip="cheer"] .pip-foot-r { animation: pip-reach-r 6.4s linear .1s infinite; }
.pip-live[data-pip="cheer"] .pip-eyes { animation: pip-cheer-eyes 6.4s linear .1s infinite; }
.pip-live[data-pip="cheer"] .pip-happy { animation: pip-cheer-happy 6.4s linear .1s infinite; }
.pip-live[data-pip="cheer"] .pip-mouth { animation: pip-cheer-mouth 6.4s linear .1s infinite; }
@keyframes pip-pounce { 0% { ${at(0, 0)} } 4% { ${at(-2, 0, -3, 1.09, 0.87)} } 7% { ${at(-3, 0, -5, 1.13, 0.81)} } 9.5% { ${at(-1, -3, 6, 0.93, 1.1)} } 12.5% { ${at(4, -17, 13, 0.92, 1.11)} } 15.5% { ${at(9, -22, 11, 0.96, 1.05)} } 18.5% { ${at(14, -15, 16, 0.94, 1.08)} } 21% { ${at(15, -1, 8, 1.01, 1)} } 23% { ${at(15, 0, 3, 1.15, 0.84)} } 26%, 34% { ${at(15, 0, 0, 1.04, 0.95)} } 38%, 40% { ${at(15, 0)} } 43% { ${at(17, 0, 3, 1.13, 0.81)} } 45% { ${at(15, -3, -6, 0.93, 1.1)} } 48% { ${at(10, -17, -13, 0.92, 1.11)} } 51% { ${at(6, -22, -11, 0.96, 1.05)} } 54% { ${at(1, -15, -16, 0.94, 1.08)} } 56.5% { ${at(0, -1, -8, 1.01, 1)} } 58.5% { ${at(0, 0, -3, 1.15, 0.84)} } 61%, 69% { ${at(0, 0, 0, 1.04, 0.95)} } 74%, 100% { ${at(0, 0)} } }
@keyframes pip-pounce-floor { 0%, 9%, 74%, 100% { transform: translate(0, 0) scale(1, 1); } 15.5% { transform: translate(8px, 0) scale(.6, .7); } 23%, 45% { transform: translate(15px, 0) scale(1.05, 1); } 51% { transform: translate(6px, 0) scale(.6, .7); } 58.5% { transform: translate(0, 0) scale(1.05, 1); } }
@keyframes pip-bow-body { 0%, 23%, 37%, 58%, 72%, 100% { transform: scale(1, 1); } 28%, 33%, 63%, 68% { transform: scale(1.1, .82); } }
@keyframes pip-bow-neck { 0%, 23%, 38%, 58%, 73%, 100% { transform: translate(0, 0) scale(1); } 28%, 33%, 63%, 68% { transform: translate(0, 16px) scale(1.03); } }
@keyframes pip-bow-scarf { 0%, 23%, 38%, 58%, 73%, 100% { transform: translate(0, 0); } 28%, 33%, 63%, 68% { transform: translate(0, 9px); } }
@keyframes pip-bow-hind { 0%, 23%, 38%, 58%, 73%, 100% { transform: translate(0, 0); } 28%, 33%, 63%, 68% { transform: translate(0, -29px); } }
@keyframes pip-bow-head { 0%, 100% { transform: rotate(0deg); } 7% { transform: rotate(-4deg); } 12.5% { transform: rotate(6deg); } 23% { transform: rotate(-3deg); } 28% { transform: rotate(9deg); } 30% { transform: rotate(3deg); } 32% { transform: rotate(10deg); } 40% { transform: rotate(0deg); } 48% { transform: rotate(-6deg); } 58.5% { transform: rotate(3deg); } 63% { transform: rotate(-9deg); } 65% { transform: rotate(-3deg); } 67% { transform: rotate(-10deg); } 75% { transform: rotate(0deg); } }
@keyframes pip-bow-ear-l { 0%, 75%, 100% { transform: rotate(0deg); } 4%, 9% { transform: rotate(9deg) scale(1, 1.12); } 15.5% { transform: rotate(-18deg); } 23% { transform: rotate(-30deg); } 28%, 34% { transform: rotate(-22deg); } 40%, 43% { transform: rotate(8deg) scale(1, 1.12); } 51% { transform: rotate(-18deg); } 58.5% { transform: rotate(-30deg); } 63%, 69% { transform: rotate(-22deg); } }
@keyframes pip-bow-ear-r { 0%, 75%, 100% { transform: rotate(0deg); } 4%, 9% { transform: rotate(-9deg) scale(1, 1.12); } 15.5% { transform: rotate(18deg); } 23% { transform: rotate(30deg); } 28%, 34% { transform: rotate(22deg); } 40%, 43% { transform: rotate(-8deg) scale(1, 1.12); } 51% { transform: rotate(18deg); } 58.5% { transform: rotate(30deg); } 63%, 69% { transform: rotate(22deg); } }
@keyframes pip-pounce-tail { 0%, 76%, 100% { transform: rotate(0deg) scale(1); } 7% { transform: rotate(14deg) scale(1); } 12.5% { transform: rotate(26deg) scale(1.05); } 18.5% { transform: rotate(-20deg) scale(1.1); } 28%, 34% { transform: rotate(-22deg) scale(1.4); } 43% { transform: rotate(10deg) scale(1); } 48% { transform: rotate(24deg) scale(1.05); } 54% { transform: rotate(-20deg) scale(1.1); } 63%, 69% { transform: rotate(-22deg) scale(1.4); } }
@keyframes pip-bow-wag { 0%, 26%, 39%, 61%, 74%, 100% { transform: rotate(0deg); } 28%, 33%, 63%, 68% { transform: rotate(-13deg); } 30.5%, 35.5%, 65.5%, 70.5% { transform: rotate(9deg); } }
@keyframes pip-reach-l { 0%, 10%, 23%, 45%, 58.5%, 100% { ${at(0, 0)} } 12.5%, 16% { ${at(3, -8, 24)} } 19.5% { ${at(1, 3, -4)} } 27%, 34% { ${at(-5, 3, 0, 1.18, 1.1)} } 38% { ${at(0, 0)} } 48%, 52% { ${at(3, -8, 24)} } 55% { ${at(1, 3, -4)} } 62%, 69% { ${at(-5, 3, 0, 1.18, 1.1)} } 73% { ${at(0, 0)} } }
@keyframes pip-reach-r { 0%, 10%, 24%, 45%, 59%, 100% { ${at(0, 0)} } 12.5%, 17.5% { ${at(-3, -8, -24)} } 21.5% { ${at(-1, 3, 4)} } 28%, 34% { ${at(5, 3, 0, 1.18, 1.1)} } 39% { ${at(0, 0)} } 48%, 53.5% { ${at(-3, -8, -24)} } 57% { ${at(-1, 3, 4)} } 63%, 69% { ${at(5, 3, 0, 1.18, 1.1)} } 74% { ${at(0, 0)} } }
@keyframes pip-cheer-eyes { 0%, 8%, 76%, 100% { opacity: 1; } 8.1%, 75.9% { opacity: 0; } }
@keyframes pip-cheer-happy { 0%, 8%, 76%, 100% { opacity: 0; } 8.1%, 75.9% { opacity: 1; } }
@keyframes pip-cheer-mouth { 0%, 8%, 76%, 100% { opacity: 0; transform: scale(.4); } 11%, 72% { opacity: 1; transform: scale(1.15); } }

/* A hint: nose up to the board, both ears forward, one paw held up like a pointing dog's. */
.pip-live[data-pip="point"] .pip-look { animation: pip-point-eyes 3.8s ease-in-out infinite; }
.pip-live[data-pip="point"] .pip-head { animation: pip-point-head 3.8s ease-in-out .14s infinite; }
.pip-live[data-pip="point"] .pip-ear-l { animation: pip-point-ear-l 3.8s ease-in-out infinite; }
.pip-live[data-pip="point"] .pip-ear-r { animation: pip-point-ear-r 3.8s ease-in-out infinite; }
.pip-live[data-pip="point"] .pip-wag { animation: pip-point-tail 3.8s ease-in-out .4s infinite; }
.pip-live[data-pip="point"] .pip-foot-l { animation: pip-point-foot 3.8s linear infinite; }
.pip-live[data-pip="point"] .pip-leg-a { animation: pip-point-leg 3.8s ease-in-out infinite; }
.pip-live[data-pip="point"] .pip-leg-a .pip-wrist { animation: pip-point-wrist 3.8s ease-in-out infinite; }
@keyframes pip-point-eyes { 0%, 84%, 100% { transform: translate(0, 0); } 6%, 58% { transform: translate(2px, -4px); } 66%, 76% { transform: translate(0, 1px); } }
@keyframes pip-point-head { 0%, 6%, 90%, 100% { transform: rotate(0deg) translateY(0); } 16%, 58% { transform: rotate(9deg) translateY(-4px); } 68%, 80% { transform: rotate(-5deg) translateY(0); } }
@keyframes pip-point-ear-l { 0%, 88%, 100% { transform: rotate(0deg) scale(1, 1); } 5%, 58% { transform: rotate(10deg) scale(1, 1.14); } 68%, 78% { transform: rotate(-8deg) scale(1, 1); } }
@keyframes pip-point-ear-r { 0%, 90%, 100% { transform: rotate(0deg) scale(1, 1); } 8%, 60% { transform: rotate(-8deg) scale(1, 1.14); } 70%, 80% { transform: rotate(8deg) scale(1, 1); } }
@keyframes pip-point-tail { 0%, 100% { transform: rotate(0deg); } 20%, 56% { transform: rotate(-18deg); } 70% { transform: rotate(4deg); } }
@keyframes pip-point-foot { 0%, 2.9%, 95%, 100% { opacity: 1; } 3%, 94.9% { opacity: 0; } }
@keyframes pip-point-leg { 0%, 2.9% { opacity: 0; transform: translate(0, 0) rotate(0deg); } 3% { opacity: 1; transform: translate(0, 0) rotate(0deg); } 14%, 84% { opacity: 1; transform: translate(-13px, -6px) rotate(112deg); } 94.9% { opacity: 1; transform: translate(0, 0) rotate(0deg); } 95%, 100% { opacity: 0; transform: translate(0, 0) rotate(0deg); } }
@keyframes pip-point-wrist { 0%, 3%, 95%, 100% { transform: rotate(0deg); } 14%, 84% { transform: rotate(-80deg); } }

/* Oops: a small start, then low, ears flat, a paw before his nose and his tail curled round. His
   eyes open again after a moment and look up. */
.pip-live[data-pip="oops"] .pip-all { animation: pip-startle 6s ease-out infinite; }
.pip-live[data-pip="oops"] .pip-neck { animation: pip-oops-neck 6s ease-in-out .06s infinite; }
.pip-live[data-pip="oops"] .pip-head { animation: pip-oops-head 6s ease-in-out .06s infinite; }
.pip-live[data-pip="oops"] .pip-ear-l { animation: pip-oops-ear-l 6s ease-in-out infinite; }
.pip-live[data-pip="oops"] .pip-ear-r { animation: pip-oops-ear-r 6s ease-in-out .03s infinite; }
.pip-live[data-pip="oops"] .pip-scarf { animation: pip-oops-scarf 6s ease-in-out .06s infinite; }
.pip-live[data-pip="oops"] .pip-tail { animation: pip-oops-tail 6s ease-in-out .2s infinite; }
.pip-live[data-pip="oops"] .pip-wag { animation: none; }
.pip-live[data-pip="oops"] .pip-foot-l { animation: pip-hide-foot 6s linear infinite; }
.pip-live[data-pip="oops"] .pip-leg-a { animation: pip-nose-leg 6s ease-in-out infinite; }
.pip-live[data-pip="oops"] .pip-leg-a .pip-wrist { animation: pip-nose-wrist 6s ease-in-out .08s infinite; }
.pip-live[data-pip="oops"] .pip-eyes { animation: pip-oops-blink 6s linear infinite; }
.pip-live[data-pip="oops"] .pip-shut { animation: pip-oops-shut 6s linear infinite; }
.pip-live[data-pip="oops"] .pip-look { animation: pip-oops-eyes 6s ease-in-out infinite; }
@keyframes pip-startle { 0%, 8%, 100% { transform: translateY(0) scale(1, 1); } 3% { transform: translateY(-4px) scale(.96, 1.05); } 6% { transform: translateY(0) scale(1.07, .92); } 14%, 52% { transform: translateY(0) scale(1.06, .93); } 62% { transform: translateY(0) scale(1, 1); } }
@keyframes pip-oops-neck { 0%, 7%, 62%, 100% { transform: translate(0, 0); } 15%, 52% { transform: translate(0, 8px); } }
@keyframes pip-oops-scarf { 0%, 7%, 62%, 100% { transform: translate(0, 0); } 15%, 52% { transform: translate(0, 4px); } }
@keyframes pip-oops-head { 0%, 6%, 100% { transform: rotate(0deg); } 15%, 26% { transform: rotate(-11deg); } 36%, 50% { transform: rotate(-7deg); } 64%, 88% { transform: rotate(7deg); } }
@keyframes pip-oops-ear-l { 0%, 100% { transform: rotate(0deg) scale(1, 1); } 4% { transform: rotate(8deg) scale(1, 1); } 12%, 52% { transform: rotate(-46deg) scale(1, .86); } 62% { transform: rotate(6deg) scale(1, 1); } 70% { transform: rotate(0deg) scale(1, 1); } }
@keyframes pip-oops-ear-r { 0%, 100% { transform: rotate(0deg) scale(1, 1); } 4% { transform: rotate(-8deg) scale(1, 1); } 12%, 52% { transform: rotate(46deg) scale(1, .86); } 62% { transform: rotate(-6deg) scale(1, 1); } 70% { transform: rotate(0deg) scale(1, 1); } }
@keyframes pip-oops-tail { 0%, 6%, 100% { transform: rotate(0deg); } 18%, 54% { transform: rotate(30deg); } 68% { transform: rotate(0deg); } }
@keyframes pip-hide-foot { 0%, 6.9%, 57%, 100% { opacity: 1; } 7%, 56.9% { opacity: 0; } }
@keyframes pip-nose-leg { 0%, 6.9% { opacity: 0; transform: rotate(0deg); } 7% { opacity: 1; transform: rotate(0deg); } 11% { opacity: 1; transform: translate(-6px, -2px) rotate(88deg); } 17%, 48% { opacity: 1; transform: translate(-6px, -3px) rotate(150deg); } 53% { opacity: 1; transform: translate(-6px, -2px) rotate(88deg); } 56.9% { opacity: 1; transform: rotate(0deg); } 57%, 100% { opacity: 0; transform: rotate(0deg); } }
@keyframes pip-nose-wrist { 0%, 100% { transform: rotate(0deg); } 11% { transform: rotate(-40deg); } 17%, 48% { transform: rotate(-12deg); } 53% { transform: rotate(-40deg); } }
@keyframes pip-oops-blink { 0%, 9.9%, 24%, 100% { opacity: 1; } 10%, 23.9% { opacity: 0; } }
@keyframes pip-oops-shut { 0%, 9.9%, 24%, 100% { opacity: 0; } 10%, 23.9% { opacity: 1; } }
@keyframes pip-oops-eyes { 0%, 22%, 100% { transform: translate(0, 0); } 28%, 52% { transform: translate(-1px, -3px); } 62% { transform: translate(0, 0); } }

/* Tired (the rest screen): slower breathing, ears out and low, tail round him, a yawn and a nod. */
.pip-live[data-pip="tired"] .pip-body { animation-duration: 6s; }
.pip-live[data-pip="tired"] .pip-neck { animation-duration: 6s; }
.pip-live[data-pip="tired"] .pip-tail { animation: pip-follow 6s ease-in-out 1s infinite; }
.pip-live[data-pip="tired"] .pip-wag { animation: none; transform: rotate(30deg); }
.pip-live[data-pip="tired"] .pip-head { animation: pip-nod 7s ease-in-out infinite; }
.pip-live[data-pip="tired"] .pip-ear-l { animation: none; transform: rotate(-34deg); }
.pip-live[data-pip="tired"] .pip-ear-r { animation: none; transform: rotate(34deg); }
.pip-live[data-pip="tired"] .pip-eyes { animation: none; opacity: 0; }
.pip-live[data-pip="tired"] .pip-shut { opacity: 1; }
.pip-live[data-pip="tired"] .pip-mouth { animation: pip-yawn 7s ease-in-out infinite; }
@keyframes pip-nod { 0%, 100% { transform: rotate(0deg) translateY(0); } 10%, 18% { transform: rotate(-4deg) translateY(-3px); } 58% { transform: rotate(11deg) translateY(5px); } 62% { transform: rotate(2deg) translateY(0); } 90% { transform: rotate(9deg) translateY(4px); } }
@keyframes pip-yawn { 0%, 28%, 100% { opacity: 0; transform: scale(.3); } 8%, 20% { opacity: 1; transform: scale(1.4, 1.7); } }

/* Thinking (the island is being restored): his head goes to one side and the other, as a fox's does
   before it pounces, and the ears are there first. */
.pip-live[data-pip="think"] .pip-look { animation: pip-think-eyes 4.8s ease-in-out infinite; }
.pip-live[data-pip="think"] .pip-head { animation: pip-think-head 4.8s ease-in-out .16s infinite; }
.pip-live[data-pip="think"] .pip-ear-l { animation: pip-think-ear-l 4.8s ease-in-out infinite; }
.pip-live[data-pip="think"] .pip-ear-r { animation: pip-think-ear-r 4.8s ease-in-out infinite; }
.pip-live[data-pip="think"] .pip-wag { animation: pip-point-tail 4.8s ease-in-out .5s infinite; }
@keyframes pip-think-eyes { 0%, 40%, 100% { transform: translate(-2px, -3px); } 47%, 92% { transform: translate(2px, -3px); } }
@keyframes pip-think-head { 0%, 40%, 100% { transform: rotate(-12deg); } 52%, 90% { transform: rotate(12deg); } }
@keyframes pip-think-ear-l { 0%, 38%, 94%, 100% { transform: rotate(8deg) scale(1, 1.12); } 46%, 88% { transform: rotate(-10deg) scale(1, 1); } }
@keyframes pip-think-ear-r { 0%, 42%, 96%, 100% { transform: rotate(10deg) scale(1, 1); } 50%, 90% { transform: rotate(-8deg) scale(1, 1.12); } }

/* Calm motion: one still pose per mood. */
body.calm-motion .pip-live, body.calm-motion .pip-live * { animation: none !important; }
body.calm-motion .pip-live[data-pip="wave"] .pip-foot-l { opacity: 0; }
body.calm-motion .pip-live[data-pip="wave"] .pip-leg-a { opacity: 1; transform: translate(-13px, -6px) rotate(112deg); }
body.calm-motion .pip-live[data-pip="wave"] .pip-leg-a .pip-wrist { transform: rotate(-80deg); }
body.calm-motion .pip-live[data-pip="wave"] .pip-head { transform: rotate(7deg); }
body.calm-motion .pip-live[data-pip="wave"] .pip-ear-l { transform: rotate(-19deg); }
body.calm-motion .pip-live[data-pip="wave"] .pip-ear-r { transform: rotate(19deg); }
body.calm-motion .pip-live[data-pip="wave"] .pip-mouth { opacity: 1; }
body.calm-motion .pip-live[data-pip="cheer"] .pip-body { transform: scale(1.1, .82); }
body.calm-motion .pip-live[data-pip="cheer"] .pip-neck { transform: translate(0, 16px) scale(1.03); }
body.calm-motion .pip-live[data-pip="cheer"] .pip-scarf { transform: translate(0, 9px); }
body.calm-motion .pip-live[data-pip="cheer"] .pip-hind { transform: translate(0, -29px); }
body.calm-motion .pip-live[data-pip="cheer"] .pip-head { transform: rotate(9deg); }
body.calm-motion .pip-live[data-pip="cheer"] .pip-ear-l { transform: rotate(-22deg); }
body.calm-motion .pip-live[data-pip="cheer"] .pip-ear-r { transform: rotate(22deg); }
body.calm-motion .pip-live[data-pip="cheer"] .pip-tail { transform: rotate(-22deg) scale(1.4); }
body.calm-motion .pip-live[data-pip="cheer"] .pip-foot-l { transform: translate(-5px, 3px) scale(1.18, 1.1); }
body.calm-motion .pip-live[data-pip="cheer"] .pip-foot-r { transform: translate(5px, 3px) scale(1.18, 1.1); }
body.calm-motion .pip-live[data-pip="cheer"] .pip-eyes { opacity: 0; }
body.calm-motion .pip-live[data-pip="cheer"] .pip-happy, body.calm-motion .pip-live[data-pip="cheer"] .pip-mouth { opacity: 1; }
body.calm-motion .pip-live[data-pip="point"] .pip-foot-l { opacity: 0; }
body.calm-motion .pip-live[data-pip="point"] .pip-leg-a { opacity: 1; transform: translate(-13px, -6px) rotate(112deg); }
body.calm-motion .pip-live[data-pip="point"] .pip-leg-a .pip-wrist { transform: rotate(-80deg); }
body.calm-motion .pip-live[data-pip="point"] .pip-head { transform: rotate(9deg) translateY(-4px); }
body.calm-motion .pip-live[data-pip="point"] .pip-look { transform: translate(2px, -4px); }
body.calm-motion .pip-live[data-pip="point"] .pip-ear-l { transform: rotate(10deg) scale(1, 1.14); }
body.calm-motion .pip-live[data-pip="point"] .pip-ear-r { transform: rotate(-8deg) scale(1, 1.14); }
body.calm-motion .pip-live[data-pip="oops"] .pip-foot-l { opacity: 0; }
body.calm-motion .pip-live[data-pip="oops"] .pip-leg-a { opacity: 1; transform: translate(-6px, -3px) rotate(150deg); }
body.calm-motion .pip-live[data-pip="oops"] .pip-leg-a .pip-wrist { transform: rotate(-12deg); }
body.calm-motion .pip-live[data-pip="oops"] .pip-neck { transform: translate(0, 8px); }
body.calm-motion .pip-live[data-pip="oops"] .pip-scarf { transform: translate(0, 4px); }
body.calm-motion .pip-live[data-pip="oops"] .pip-head { transform: rotate(-9deg); }
body.calm-motion .pip-live[data-pip="oops"] .pip-ear-l { transform: rotate(-46deg) scale(1, .86); }
body.calm-motion .pip-live[data-pip="oops"] .pip-ear-r { transform: rotate(46deg) scale(1, .86); }
body.calm-motion .pip-live[data-pip="oops"] .pip-tail { transform: rotate(30deg); }
body.calm-motion .pip-live[data-pip="tired"] .pip-head { transform: rotate(8deg) translateY(3px); }
body.calm-motion .pip-live[data-pip="think"] .pip-head { transform: rotate(-12deg); }
body.calm-motion .pip-live[data-pip="think"] .pip-ear-l { transform: rotate(8deg) scale(1, 1.12); }
`.replaceAll(NEUTRAL, 'none');
