// A side elevation of the lock. Geometry, waterlines and boat positions follow the model.
const LockSection = (() => {
    "use strict";

    const high = 134, low = 244, bed = 294, height = 411;
    const waterY = volume => low - (low - high) * volume / Liftwater.FULL;
    const mix = (a, b, t) => a + (b - a) * t;

    function path(ctx, points, fill, stroke, weight = 1) {
        ctx.beginPath();
        points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
        if (fill) { ctx.closePath(); ctx.fillStyle = fill; ctx.fill(); }
        if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = weight; ctx.stroke(); }
    }

    function box(ctx, x, y, w, h, color) {
        ctx.fillStyle = color;
        ctx.fillRect(x, y, w, h);
    }

    function label(ctx, text, x, y, size, color, align = "center", bold = false) {
        ctx.font = (bold ? "bold " : "") + size + "px system-ui, sans-serif";
        ctx.fillStyle = color;
        ctx.textAlign = align;
        ctx.fillText(text, x, y);
    }

    function landscape(ctx, w) {
        const sky = ctx.createLinearGradient(0, 0, 0, low);
        sky.addColorStop(0, "#d6e9e3"); sky.addColorStop(1, "#ffedc6");
        box(ctx, 0, 0, w, bed, sky);
        ctx.fillStyle = "#fff1c5";
        ctx.beginPath(); ctx.arc(w * .78, 66, 24, 0, Math.PI * 2); ctx.fill();
        path(ctx, [[0, 149], [.08*w, 125], [.17*w, 131], [.27*w, 110], [.39*w, 130],
            [.55*w, 97], [.65*w, 111], [.80*w, 89], [.92*w, 100], [w, 84], [w, bed], [0, bed]], "#b3c6b0");
        path(ctx, [[0, 167], [.16*w, 147], [.29*w, 164], [.48*w, 125], [.59*w, 143],
            [.71*w, 119], [.88*w, 128], [w, 104], [w, bed], [0, bed]], "#95af95");

        // Far-bank trees and a lock cottage give the water levels a fixed reference.
        for (const [part, y, h] of [[.03,171,24],[.07,165,37],[.10,164,22],[.23,164,33],
            [.25,165,19],[.58,142,28],[.61,143,17],[.94,122,37],[.975,119,26]]) {
            const x = part * w;
            box(ctx, x - 1, y - h * .6, 2, h * .65, "#677e69");
            ctx.fillStyle = "#78977d"; ctx.beginPath();
            ctx.ellipse(x, y - h*.6, h*.19, h*.48, -.08, 0, Math.PI * 2); ctx.fill();
        }
        const x = w * .81;
        box(ctx, x, 101, 44, 28, "#dfc48d"); box(ctx, x + 32, 82, 5, 13, "#6e7366");
        path(ctx, [[x-5,102],[x+6,87],[x+36,87],[x+50,102]], "#637367");
        box(ctx, x+5, 108, 7, 9, "#5f7470"); box(ctx, x+19, 108, 7, 9, "#5f7470");
        box(ctx, x+33, 111, 7, 18, "#64746a");
    }

    function water(ctx, x, right, y, floor, phase, light = false) {
        if (floor <= y || right <= x) return;
        const gradient = ctx.createLinearGradient(0, y, 0, floor);
        gradient.addColorStop(0, light ? "#77bfae" : "#5aafac");
        gradient.addColorStop(1, light ? "#55979a" : "#347c84");
        box(ctx, x, y, right-x, floor-y, gradient);
        box(ctx, x, y, right-x, 3, "#c4efdb");
        ctx.save(); ctx.beginPath(); ctx.rect(x+2, y+4, right-x-4, Math.max(0,floor-y-4)); ctx.clip();
        ctx.strokeStyle = "#c9f3e040"; ctx.lineWidth = 1.5;
        for (let row = 0; row < 4; row++) {
            const wy = y + 10 + row*23;
            for (let wx = x-25 + row*13 + phase*9; wx < right; wx += 68) {
                path(ctx, [[wx,wy],[wx+17,wy],[wx+23,wy-1]], null, "#b1dfd65c", 1.5);
            }
        }
        ctx.restore();
    }

    function pipe(ctx, points, active) {
        ctx.lineJoin = "round"; ctx.lineCap = "round";
        path(ctx, points, null, "#726852", 11);
        path(ctx, points, null, active ? "#74d6cb" : "#c1b699", 6);
        ctx.lineCap = "butt";
    }

    // Inset across the side culvert. Both tanks share a datum and vertical scale.
    function pondSection(ctx, w, compact, chamber, pond, exchanging) {
        box(ctx, 0, 328, w, height-328, "#eee5cc");
        box(ctx, 0, 328, w, 2, "#a99f81");
        const left = w*.36, right = w*.70, width = w*.23, top = 356, floor = 396;
        const x1 = left + width, mid = (x1 + right)/2;
        pipe(ctx, [[x1,floor-5],[right,floor-5]], exchanging);
        if (exchanging) {
            const direction = chamber >= pond ? 1 : -1;
            path(ctx, [[mid-4*direction,floor-11],[mid+4*direction,floor-5],[mid-4*direction,floor+1]],
                null, "#225c58", 2.5);
        } else {
            path(ctx, [[mid,floor-12],[mid,floor+2]], null, "#615541", 3);
        }
        for (const [x, volume, name] of [[left,chamber,"Chamber"],[right,pond,"Side pond"]]) {
            box(ctx,x-3,top-2,width+6,floor-top+5,"#857e66");
            box(ctx,x,top,width,floor-top,"#faf3df");
            water(ctx,x,x+width,floor-volume/Liftwater.FULL*(floor-top),floor,0,true);
            label(ctx,name,x+width/2,350,compact ? 17 : 15,"#4c5848","center",true);
        }
        label(ctx,"POND EXCHANGE",w*.035,357,compact ? 15 : 16,"#535e49","left",true);
        label(ctx,Crossings.amount(pond) + " m³ stored",w*.035,385,compact ? 20 : 24,"#30443a","left",true);
    }

    function gate(ctx, x, open) {
        box(ctx, x-11, bed-5, 22, 10, "#655d4b");
        if (open) {
            ctx.save(); ctx.setLineDash([4,6]);
            path(ctx, [[x,high-8],[x,bed-6]], null, "#304d4659", 2); ctx.restore();
            path(ctx, [[x-5,high-13],[x+14,high-23],[x+14,high-13],[x-5,high-3]], "#9c8459", "#5d574c", 2);
        } else {
            box(ctx, x-6, high-11, 12, bed-high+7, "#755e43");
            box(ctx, x-5, high-10, 4, bed-high+8, "#b7915a");
            for (let y = high+9; y < bed-4; y += 21) box(ctx, x-6, y, 12, 3, "#514f43");
        }
        box(ctx, x-2, high-31, 4, 21, "#596862");
        box(ctx, x-7, high-32, 14, 4, "#3d554c");
    }

    function vessel(ctx, x, y, scale, facing, color, name) {
        ctx.save(); ctx.translate(x,y); ctx.scale(scale,scale);
        ctx.save(); ctx.scale(facing,1);
        path(ctx, [[-57,-9],[-45,-8],[34,-8],[58,-16],[53,-2],[40,5],[-45,5]], color, "#263f3a", 2);
        box(ctx,-37,-29,54,20,"#f3dfb0");
        path(ctx,[[-42,-29],[-38,-34],[17,-34],[24,-29]],"#505e4e");
        box(ctx,-31,-25,9,10,"#365855"); box(ctx,-17,-25,9,10,"#365855"); box(ctx,0,-25,11,14,color);
        box(ctx,7,-42,5,9,"#576659"); box(ctx,5,-43,9,3,"#384a42");
        path(ctx, [[-54,-8],[-28,-6],[28,-6],[54,-12]], null, "#f6d68b", 2);
        ctx.restore();
        label(ctx, name, 0, -48, 17, "#183d39", "center", true);
        ctx.restore();
    }

    function drawBoats(ctx, s, previous, t, w, compact, chamber) {
        const course = Liftwater.course(s.course);
        const center = w*.5, scale = compact ? .72 : 1;
        const dock = (side, i = 0) => side === "lower" ? w*.19 - i*120*scale : w*.81 + i*120*scale;
        const paint = (b, x, y) => vessel(ctx, x, y, scale, b.from === "lower" ? 1 : -1,
            ["#bc6749", "#396b75", "#7b6d9d"][course.fleet.indexOf(b)], b.name);
        const trip = s.passage || (t < 1 ? previous.passage : null);
        for (const side of ["lower", "upper"]) {
            Liftwater.waiting(s, side).forEach((boat, i) => {
                if (boat.name !== trip?.name) paint(boat, dock(side, i), side === "lower" ? low : high);
            });
        }
        if (s.aboard && s.aboard !== trip?.name) paint(course.fleet.find(b => b.name === s.aboard), center, waterY(chamber));
        if (!trip) return;
        const startStep = previous.passage?.step ?? 0;
        const endStep = s.passage?.step ?? Liftwater.PASSAGE;
        const progress = mix(startStep, endStep, t) / Liftwater.PASSAGE;
        const exit = trip.side === "lower" ? -62 : w+62;
        const x = trip.direction === "in" ? mix(dock(trip.side), center, progress) : mix(center, exit, progress);
        paint(course.fleet.find(b => b.name === trip.name), x, trip.side === "lower" ? low : high);
    }

    function draw(canvas, s, previous, t) {
        const rect = canvas.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const dpr = window.devicePixelRatio || 1;
        const width = Math.round(rect.width * dpr), pixelsHigh = Math.round(rect.height * dpr);
        if (canvas.width !== width || canvas.height !== pixelsHigh) { canvas.width = width; canvas.height = pixelsHigh; }
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        const compact = rect.width < 540, w = compact ? 550 : 960;
        ctx.setTransform(width/w, 0, 0, pixelsHigh/height, 0, 0);
        const left = w*.29, right = w*.71;
        const chamber = mix(previous.chamber, s.chamber, t), pond = mix(previous.pond, s.pond, t);
        const active = s.paddle || (t < 1 ? previous.paddle : null);
        landscape(ctx, w);
        // Masonry on the far chamber wall, visible above a falling waterline.
        box(ctx, left, high-4, right-left, bed-high+4, "#aea58a");
        ctx.save(); ctx.beginPath(); ctx.rect(left,high,right-left,bed-high); ctx.clip();
        for (let row = 0; row < 10; row++) {
            const y = high+row*19;
            box(ctx, left, y, right-left, 1.4, "#d3c8aa");
            for (let x = left-(row%2)*24; x < right; x+=49) box(ctx,x,y,1.5,19,"#d3c8aa");
        }
        ctx.restore();
        box(ctx, left, high-6, right-left, 5, "#697c68");
        water(ctx, 0, left, low, bed, 0);
        water(ctx, left, right, waterY(chamber), bed, active ? t : 0);
        water(ctx, right, w, high, bed, 0, true);
        for (let n=0; n<=4; n++) {
            const y = waterY(n*Liftwater.AREA);
            box(ctx,right-23,y,10,2,"#274f4d");
            label(ctx,n + (n===4 ? " m" : ""),right-27,y+5,compact ? 15 : 13,"#193e3b","right",true);
        }
        box(ctx, 0, bed, w, height-bed, "#ded0b1");
        box(ctx, 0, bed, w, 6, "#978b70");
        for (let x=8; x<w; x+=58) path(ctx, [[x,bed+29],[x+15,bed+27],[x+28,bed+27]], null, "#c5b697", 2);

        const spread = compact ? 28 : 45;
        pipe(ctx, [[left-spread,bed-10],[left-spread,bed+19],[left+spread,bed+19],[left+spread,bed-10]], active === "drain");
        pipe(ctx, [[right-spread,bed-10],[right-spread,bed+19],[right+spread,bed+19],[right+spread,bed-10]], active === "fill");
        pondSection(ctx, w, compact, chamber, pond, active === "pond");
        gate(ctx,left,s.gate==="lower"); gate(ctx,right,s.gate==="upper");
        drawBoats(ctx,s,previous,t,w,compact,chamber);
        for (const [x, text] of [[left/2,"LOWER CANAL"],[w/2,"CHAMBER"],[(w+right)/2,"UPPER CANAL"]]) {
            label(ctx,text,x,31,compact ? 15 : 16,"#37594f","center",true);
        }
    }

    function mount(canvas) {
        let request = 0, last = null;
        const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
        const observer = new ResizeObserver(() => { if (last) draw(canvas, last, last, 1); });
        observer.observe(canvas);
        return function show(s, previous = s) {
            cancelAnimationFrame(request);
            last = s;
            if (previous === s || reduce.matches) { draw(canvas, s, s, 1); return; }
            const began = performance.now();
            function frame(now) {
                const t = Math.min(1, (now-began)/200);
                draw(canvas, s, previous, t);
                if (t < 1) request = requestAnimationFrame(frame);
            }
            request = requestAnimationFrame(frame);
        };
    }
    return {mount};
})();
