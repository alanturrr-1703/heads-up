"""Build Pip with npm run build:pip. Blender coordinates: Z up, face toward -Y."""
import json
import struct
from math import cos, pi, sin
from pathlib import Path

import bpy

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = 30
scene.frame_start = 0
scene.frame_end = 120
out = Path(__file__).resolve().parents[1] / 'web/models/pip.glb'


def paint(name, hexcode):
    mat = bpy.data.materials.new(name)
    rgb = [v / 255 for v in bytes.fromhex(hexcode)]
    mat.diffuse_color = [((v + .055) / 1.055) ** 2.4 for v in rgb] + [1]
    shader = mat.node_tree.nodes['Principled BSDF'].inputs
    shader['Base Color'].default_value = mat.diffuse_color
    shader['Specular IOR Level'].default_value = 0
    shader['Metallic'].default_value = 0
    shader['Roughness'].default_value = 1
    return mat


skin = paint('Down', '99DCD3')
wing = paint('Teal', '75C4C1')
cream = paint('Oat', 'FFF0CE')
ink = paint('Ink', '243346')
fruit = paint('Apricot', 'FFBA77')
blush = paint('Peach', 'F6B59E')


def part(name, parent, at=(0, 0, 0), mesh=None):
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    obj.parent = parent
    obj.location = at
    return obj


def surface(name, parent, at, color, verts, faces, outline=True):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.materials.append(color)
    for face in mesh.polygons:
        face.use_smooth = True
    obj = part(name, parent, at, mesh)
    if outline:
        obj['outline'] = True
    return obj


# Rounded shapes share their mesh across repeated parts, including the two eyes.
spheres = {}


def oval(name, parent, at, radii, color, tilt=0, outline=True, steps=16):
    if (color, steps) not in spheres:
        bpy.ops.mesh.primitive_uv_sphere_add(segments=steps, ring_count=steps // 2)
        origin = bpy.context.object
        mesh = origin.data
        # Blender creates sphere faces in varying order. Sort them for repeatable GLB bytes.
        vertices = [v.co.copy() for v in mesh.vertices]
        faces = sorted(tuple(face.vertices) for face in mesh.polygons)
        mesh.clear_geometry()
        mesh.from_pydata(vertices, [], faces)
        mesh.materials.append(color)
        for face in mesh.polygons:
            face.use_smooth = True
        spheres[color, steps] = mesh
        bpy.data.objects.remove(origin, do_unlink=True)
    obj = part(name, parent, at, spheres[color, steps])
    obj.scale = radii
    obj.rotation_euler.y = tilt
    if outline:
        obj['outline'] = True
    return obj


def rings(name, parent, at, color, profile, n=24, outline=True):
    """A stack of elliptical sections from bottom to top, with optional offset."""
    verts, faces = [], []
    for z, rx, ry, x, y in profile:
        for i in range(n):
            a = i * 2 * pi / n
            verts.append((x + rx * cos(a), y + ry * sin(a), z))
    for j in range(0, len(verts) - n, n):
        for i in range(n):
            a, b = j + i, j + (i + 1) % n
            faces.append((a, b, b + n, a + n))
    faces.extend([tuple(reversed(range(n))), tuple(range(len(verts) - n, len(verts)))])
    return surface(name, parent, at, color, verts, faces, outline)


pip = part('Pip', None)
body = part('Breath', pip)
# Pear silhouette with a flatter base and plump cheeks.
profile = []
for i in range(1, 20):
    a = pi * (i / 20 - .5)
    r = cos(a) ** .90 * (1 - .094 * sin(a))
    profile.append((1.10 + .97 * sin(a), 1.025 * r, .86 * r, 0, 0))
rings('Plumage', body, (0, 0, 0), skin, profile, 32)
oval('Bib', body, (0, -.561, .784), (.686, .369, .55), cream, outline=False, steps=24)
rings('Bill', body, (0, -.932, 1.117), fruit, [
    (-.103, .023, .023, 0, -.123), (-.08, .083, .08, 0, -.097),
    (-.002, .17, .16, 0, -.046), (.049, .176, .158, 0, -.032),
    (.089, .132, .107, 0, -.015), (.103, .06, .05, 0, 0)], 16)

eyes = part('Blink', body, (0, 0, 1.372))
wings = []
for s, side in [(-1, 'L'), (1, 'R')]:
    oval('Eye' + side, eyes, (s * .366, -.774, 0), (.127, .094, .148), ink, outline=False)
    cheek = oval('Blush' + side, body, (s * .614, -.687, 1.166), (.145, .04, .081), blush, outline=False)
    cheek.rotation_euler.z = s * .58
    rings('Tuft' + side, body, (s * .538, -.04, 1.858), skin, [
        (-.16, .245, .235, 0, 0), (.02, .199, .165, .018*s, 0),
        (.135, .134, .11, .080*s, .009), (.251, .069, .066, .149*s, .022),
        (.298, .023, .024, .175*s, .03)], 14)
    oval('Foot' + side, pip, (s * .414, -.222, .135), (.28, .357, .132), fruit, s * -.055, steps=20)
    joint = part('Flap' + side, body, (s * .87, -.13, 1.211))
    oval('Wing' + side, joint, (s * .14, -.094, -.288), (.193, .26, .405), wing, -s * .415, steps=20)
    wings.append(joint)


coral = paint('Poppy', 'F39789')
red = paint('Garnet', 'D36B62')
yellow = paint('Butter', 'FFDC88')
blue = paint('Sky', '8BBBE2')
ice = paint('Snow', 'BDDDF6')
cloud = paint('Cloud', 'CCDDEC')
navy = paint('Indigo', '384967')


def arc(name, parent, center, rx, ry, radius, color, sweep=2*pi, start=0, scale=1, steps=28, outline=True, sides=8):
    """Elliptical tube. The last two axes are the depth and height of the yarn."""
    verts, faces = [], []
    closed = sweep == 2*pi
    for i in range(steps if closed else steps + 1):
        a = start + sweep * i / steps
        for j in range(sides):
            b = 2*pi*j/sides
            verts.append(((rx + radius*cos(b))*cos(a), (ry + radius*cos(b))*sin(a), radius*sin(b)*scale))
    for i in range(steps):
        for j in range(sides):
            a, b = sides*i+j, sides*i+(j+1)%sides
            faces.append((a, (a+sides) % len(verts), (b+sides) % len(verts), b))
    return surface(name, parent, center, color, verts, faces, outline)


# Umbrella: one continuous scalloped edge and alternating fabric panels.
umbrella = part('Umbrella', pip, (1.34, -.305, 1.004))
umbrella.rotation_euler.y = -.276
oval('Shaft', umbrella, (0, 0, .68), (.042, .042, 1.027), navy, outline=False)
hook = arc('Crook', umbrella, (-.127, 0, -.20), .127, .127, .042, navy, pi, pi, steps=12, outline=False, sides=6)
hook.rotation_euler.x = pi/2
oval('Grip', umbrella, (-.254, 0, -.188), (.052, .052, .073), navy, outline=False)
oval('Ferrule', umbrella, (0, 0, 2.025), (.068, .068, .113), red)
verts, faces = [], []
segments = 48
for j in range(7):
    a = .025 + j * 1.47/6
    for i in range(segments):
        b = 2*pi*i/segments
        r = 1.035*sin(a)
        scallop = .155*abs(sin(4*b))**.76 * sin(a)**6
        verts.append((r*cos(b), r*sin(b), 1.599 + .425*cos(a) + scallop))
        if j:
            v, w = (j-1)*segments+i, (j-1)*segments+(i+1)%segments
            faces.append((v, v+segments, w+segments, w))
canopy = surface('Canopy', umbrella, (0, 0, 0), coral, verts, faces, False)
canopy.data.materials.append(yellow)
for i, face in enumerate(canopy.data.polygons):
    face.material_index = (i % segments // 6) % 2
# Piping follows the same arc as the fabric, even under the canopy.
trim = arc('Piping', umbrella, (0, 0, 1.630), 1.032, 1.032, .022, navy, steps=segments, outline=False, sides=5)
for v in trim.data.vertices:
    v.co.z += .152*abs(sin(4*2*pi*(v.index//5)/segments))**.76
for i in range(8):
    angle = i*pi/4
    oval('Tip', umbrella, (1.032*cos(angle), 1.032*sin(angle), 1.63), (.036, .036, .036), navy, outline=False, steps=8)

# A cuff and raised knit ribs keep the cap legible at the narrow map size.
hat = part('Beanie', body, (.018, 0, 1.896))
hat.rotation_euler.y = .072
rings('Cap', hat, (0, 0, 0), coral, [
    (-.063, .796, .691, 0, 0), (.135, .807, .676, 0, 0), (.267, .749, .644, .012, 0),
    (.389, .631, .546, .034, 0), (.502, .456, .404, .063, 0), (.55, .282, .267, .086, 0),
    (.564, .1, .11, .112, 0)], 24)
arc('Cuff', hat, (0, 0, .014), .79, .68, .101, red, scale=1.27)
for i in range(32):
    a = 2*pi*i / 32
    oval('Rib', hat, (.883*cos(a), .77*sin(a), .014), (.022, .022, .089), coral, outline=False, steps=8)
arc('Stripe', hat, (.029, 0, .319), .702, .603, .029, cream, scale=1.17, outline=False, sides=5)
oval('Pom', hat, (.12, 0, .679), (.195, .195, .19), cream, steps=24)
for i in range(7):
    a = 2*pi*i/7
    oval('Fleece', hat, (.12+.133*cos(a), 0, .68+.126*sin(a)), (.08, .088, .083), cream, outline=False, steps=24)

scarf = part('Scarf', body, (0, 0, .855))
scarf.rotation_euler.y = -.098
arc('Wrap', scarf, (0, 0, 0), .972, .887, .111, coral, scale=1.32)
arc('Welt', scarf, (0, 0, -.068), .978, .886, .088, red, scale=.82, outline=False, sides=5)
oval('Knot', scarf, (.766, -.708, .004), (.188, .194, .181), red, -.1)
end = part('Tucked', scarf, (.754, -.69, 0))
end.rotation_euler.y = -.194
rings('Tail', end, (0, 0, 0), coral, [
    (-.539, .086, .045, 0, 0), (-.517, .138, .073, 0, 0),
    (-.463, .144, .081, 0, 0), (-.198, .14, .096, 0, -.037), (0, .107, .066, 0, 0)], 16)
for z in (-.432, -.362):
    arc('Band', end, (0, -.016, z), .134, .078, .018, cream, steps=12, outline=False, sides=4)

stream = part('Stream', scarf, (.762, -.612, .008))
# Two windblown ends of different lengths, with rounded stitched hems.
for length, offset, angle in [(.998, .061, -.196), (.813, -.054, .24)]:
    ribbon = rings('Ribbon', stream, (0, 0, offset), coral if offset > 0 else red, [
        (length*t, .135 if t < .965 else .109, .072, .074*sin(2*pi*t), 0)
        for t in (0, .13, .24, .38, .5, .62, .76, .875, .96, 1)], 12)
    ribbon.rotation_euler.y = pi/2 + angle

shades = part('Sunglasses', body, (0, -.882, 1.383))
oval('Bridge', shades, (0, -.056, .046), (.207, .053, .05), ink, outline=False)
for s in (-1, 1):
    lens = part('Frame', shades, (.365*s, -.008, 0))
    lens.rotation_euler.z = s*.24
    rings('Lens', lens, (0, 0, 0), navy, [
        (-.21, .096, .062, 0, 0), (-.174, .209, .084, 0, 0),
        (-.1, .27, .09, 0, 0), (.097, .302, .095, 0, 0),
        (.154, .266, .08, 0, 0), (.166, .2, .064, 0, 0)], 16)
    oval('Brow', lens, (0, -.03, .15), (.32, .086, .045), ink, outline=False)
    oval('Hinge', lens, (s*.246, -.105, .093), (.032, .028, .032), yellow, outline=False, steps=8)
    arm = oval('Arm', shades, (s*.753, .288, .12), (.055, .34, .049), ink, outline=False)
    arm.rotation_euler.z = -.49*s


# Trip wardrobe. Keep the chest open between the jacket panels so the event
# is still readable in bad weather. The fabric colours are swapped in pip3d.js.
lilac = paint('Lilac', 'B8A4DF')
jersey = paint('Jersey', '8BBBE2')
shell = paint('Shell', 'B5CFEA')
shirt = part('Shirt', body)
cut = [(.216, .54), (.25, .63), (.329, .748), (.456, .881),
       (.61, .985), (.775, 1.053), (.91, 1.079), (.975, 1.076)]
rings('Tee', shirt, (0, 0, 0), jersey, [(z, r, .85*r, 0, 0) for z, r in cut], 32)
arc('Neck', shirt, (0, 0, .953), 1.07, .907, .036, cream, outline=False)


def radius_at(z):
    for (bottom, r0), (top, r1) in zip(cut, cut[1:]):
        if bottom <= z <= top:
            return r0 + (r1-r0)*(z-bottom)/(top-bottom)
    raise ValueError(z)


def panel(name, parent, color, start, end, lift, rows=cut):
    """Wrap a panel around the shirt, using angles measured from the front."""
    verts, faces = [], []
    steps = max(3, round(10*(end-start)))
    for z, r in rows:
        for i in range(steps+1):
            a = start + i*(end-start)/steps
            v = len(verts)
            verts.append(((r+lift)*sin(a), -.85*(r+lift)*cos(a), z))
            if i and v > steps:
                faces.append((v-steps-2, v-steps-1, v, v-1))
    return surface(name, parent, (0, 0, 0), color, verts, faces, False)


def fabric(name, parent, color, corners):
    """Subdivide patches so the middle of a diagonal doesn't sink into the belly."""
    def lerp(a, b, t):
        return tuple(x + (y-x)*t for x, y in zip(a, b))
    bl, br, tr, tl = corners
    verts, faces = [], []
    for j in range(5):
        left, right = lerp(bl, tl, j/4), lerp(br, tr, j/4)
        for i in range(5):
            a, z = lerp(left, right, i/4)
            r = radius_at(z) + .024
            v = len(verts)
            verts.append((r*sin(a), -.85*r*cos(a), z))
            if i and j:
                faces.append((v-6, v-5, v, v-1))
    return surface(name, parent, (0, 0, 0), color, verts, faces, False)


jacket = part('Jacket', body)
panel('JacketBack', jacket, shell, .563, 2*pi-.563, .054)
for s, joint in zip((-1, 1), wings):
    start = .50 if s == 1 else -.57
    panel('Zip', jacket, cream, start, start+.07, .065)
    sleeve = part('Sleeve' + ('L' if s < 0 else 'R'), joint)
    oval('Shoulder', sleeve, (s*.088, -.094, -.174), (.22, .285, .254), shell, -s*.415)
    cuff = arc('SleeveHem', sleeve, (s*.145, -.094, -.296), .195, .257, .026,
               cream, steps=18, outline=False, sides=5)
    cuff.rotation_euler.y = -s*.415

# Soft collar and stitched baffles distinguish the winter coat from the windbreaker.
quilt = part('Quilt', jacket)
for s in (-1, 1):
    start, end = (.57, 1.46) if s == 1 else (-1.46, -.57)
    for z in (.51, .714):
        panel('Seam', quilt, lilac, start, end, .067, [(h, radius_at(h)) for h in (z-.014, z+.014)])
    lapel = oval('FleeceCollar', quilt, (s*.75, -.717, .96), (.227, .099, .084), cream, -s*.075, False)
    lapel.rotation_euler.z = s*.73

smart = part('smart', body)
panel('Shirtfront', smart, cream, -.252, .252, .025)
for s in (-1, 1):
    oval('Bow', smart, (s*.216, -.959, .768), (.202, .115, .167), coral, s*.19)
oval('TieKnot', smart, (0, -1.028, .768), (.113, .105, .113), red)
for z, y in [(.516, -.821), (.391, -.724)]:
    oval('Button', smart, (0, y, z), (.046, .048, .046), navy, outline=False, steps=12)

night = part('night', body)
# A five-point applique with a slightly raised centre.
verts = [(0, -.943, .658)]
for i in range(10):
    a = 2*pi*i/10 + .12
    r = .304 if i % 2 == 0 else .143
    verts.append((-r*sin(a), -.895 - .23*r*cos(a), .66+r*cos(a)))
surface('Star', night, (0, 0, 0), yellow, verts, [(0, i+1, (i+1)%10+1) for i in range(10)], False)
for s in (-1, 1):
    for a, z in [(.38, .78), (.35, .49), (.79, .68)]:
        fabric('Confetti', night, cream, [(a*s-.058, z), (a*s, z-.074),
                                         (a*s+.058, z), (a*s, z+.074)])

game = part('game', body)
for s in (-1, 1):
    start = .343 if s > 0 else -.456
    panel('TeamStripe', game, cream, start, start+.113, .023)
fabric('SevenTop', game, cream, [(-.204, .752), (.21, .752), (.21, .878), (-.204, .878)])
fabric('Seven', game, cream, [(-.22, .372), (-.038, .372), (.21, .752), (.05, .752)])
cap = part('Ballcap', game, (0, 0, 1.854))
cap.rotation_euler.y = -.099
rings('Crown', cap, (0, 0, 0), navy, [(0, .837, .738, 0, 0), (.154, .816, .72, 0, 0),
    (.322, .713, .611, 0, 0), (.48, .506, .435, 0, 0), (.553, .203, .174, 0, 0),
    (.565, .049, .048, 0, 0)])
oval('Brim', cap, (0, -.632, .012), (.802, .545, .068), blue, steps=24)
oval('TopButton', cap, (0, 0, .562), (.088, .088, .059), blue, outline=False)

active = part('active', body)
for s in (-1, 1):
    points = [(0, .42), (.46*s, .665), (.46*s, .817), (0, .579)]
    fabric('Chevron', active, cream, points[::s])
band = part('Headband', active)
arc('Sweatband', band, (0, 0, 1.796), .746, .636, .098, coral, scale=1.3)
arc('Tape', band, (0, 0, 1.796), .834, .723, .029, cream, outline=False, sides=6)

travel = part('travel', body)
pack = part('Backpack', travel, (.477, .516, .976))
rings('Bag', pack, (0, 0, 0), fruit, [(-.67, .538, .28, 0, 0), (-.59, .715, .39, 0, 0),
    (-.31, .739, .402, 0, 0), (.236, .734, .394, 0, 0), (.477, .609, .354, 0, 0),
    (.575, .432, .325, 0, 0), (.612, .243, .21, 0, 0)])
oval('SidePocket', pack, (.687, -.039, -.237), (.166, .256, .254), red)
oval('Bedroll', pack, (.031, 0, .562), (.732, .221, .211), lilac, steps=20)
for s in (-1, 1):
    start = .235 if s == 1 else -.445
    panel('Strap', travel, fruit, start, start+.21, .074)
    buckle = oval('Buckle', travel, (s*.36, -.887, .637), (.128, .055, .07), navy, outline=False)
    buckle.rotation_euler.z = s*.31

# Shoes follow the feet, which hop but don't stretch with the breathing torso.
shoes = part('Sneakers', pip)
for s in (-1, 1):
    shoe = part('Trainer', shoes, (s*.414, -.23, 0))
    shoe.rotation_euler.z = s*.105
    rings('Sole', shoe, (0, 0, 0), cream, [(.008, .24, .31, 0, 0), (.04, .309, .392, 0, 0),
        (.087, .311, .397, 0, 0)], 18)
    rings('Upper', shoe, (0, 0, 0), red, [(.087, .311, .395, 0, 0), (.153, .299, .382, 0, 0),
        (.228, .251, .314, 0, 0), (.278, .159, .211, 0, 0)], 18, False)
    for y, z in [(-.382, .16), (-.338, .212)]:
        oval('Lace', shoe, (0, y, z), (.115, .027, .022), cream, outline=False, steps=12)

casual = part('casual', body)
for z in (.535, .78):
    panel('Stripe', casual, cream, 0, 2*pi, .013, [(h, radius_at(h)) for h in (z-.05, z, z+.05)])


# Scenery is separate from the bird, so it stays in the sky during a hop.
sun = part('Sun', None, (1.117, .28, 2.48))
oval('Disk', sun, (0, 0, 0), (.295, .18, .295), yellow, steps=20)
for i in range(8):
    a = i*pi/4
    oval('Ray', sun, (.41*sin(a), 0, .41*cos(a)), (.039, .039, .083), fruit, a, False, steps=20)

overcast = part('Cloud', None, (.771, .25, 2.54))
for x, z, r in [(-.354, -.022, .209), (-.079, .056, .295), (.202, -.002, .23), (.416, -.06, .159)]:
    oval('Puff', overcast, (x, 0, z), (r, r, r), cloud, steps=16)
oval('Base', overcast, (.013, -.021, -.125), (.5, .18, .119), cloud, steps=16)

fog = part('Fog', None)
for x, y, z, width in [(-.841, -.92, .529, .635), (.896, -.93, .355, .593),
                        (.881, .255, 1.475, .58), (-.892, .247, 1.817, .58)]:
    wisp = part('Wisp', fog, (x, y, z))
    oval('Mist', wisp, (0, 0, 0), (width, .132, .075), cloud, outline=False, steps=16)
    for dx, height in [(-.14, .112), (.192, .079)]:
        oval('Mist', wisp, (dx, .021, .051), (.266, .118, height), cloud, outline=False)

rain = part('Rain', None)
snow = part('Snow', None)
wind = part('Wind', None)
for i, (x, z) in enumerate([(-1.432, 1.8), (-1.24, 2.72), (-1.34, 1.231), (1.403, 1.601),
                            (-1.465, .509), (1.31, .447), (1.457, .854), (-.729, 2.497)]):
    oval('Drop', rain, (x, .225, z), (.042, .042, .128), blue, .188, False, steps=12)
    flake = part('Flake', snow, (x*.98, .286, z))
    if i % 3:
        for angle in (0, pi/3, 2*pi/3):
            oval('Crystal', flake, (0, 0, 0), (.031, .031, .119), ice, angle, False, steps=12)
    else:
        oval('Snowball', flake, (0, 0, 0), (.068, .068, .068), ice, outline=False, steps=12)

for x, z, width in [(-1.137, 2.236, .45), (-1.396, 2.012, .2), (-1.392, 1.524, .213),
                    (-1.289, .644, .288), (1.086, 1.868, .342), (1.362, 2.099, .22)]:
    oval('Gust', wind, (x, .212, z), (width, .033, .033), blue, .023, False, steps=12)


def animate(obj, name, keys):
    for frame, props in keys:
        for prop, value in props.items():
            setattr(obj, prop, value)
            obj.keyframe_insert(prop, frame=frame)
    data = obj.animation_data
    track = data.nla_tracks.new()
    track.name = name
    track.strips.new(name, 0, data.action)
    data.action = None


unit = (1, 1, 1)
animate(body, 'Idle', [(0, dict(scale=unit)), (54, dict(scale=(.982, .982, 1.048))),
                       (120, dict(scale=unit))])
animate(eyes, 'Idle', [(f, dict(scale=(1, 1, h))) for f, h in
                       [(0, 1), (74, 1), (77, .105), (79, .105), (82, 1), (120, 1)]])
animate(pip, 'Hop', [(frame, dict(location=(0, 0, z), scale=(w, w, h)))
                     for frame, z, w, h in [(0, 0, 1, 1), (3, 0, 1.06, .91),
                        (6, .16, .97, 1.045), (10, .296, .99, 1),
                        (15, 0, 1.04, .934), (19, 0, 1, 1)]])
for joint, s in zip(wings, (-1, 1)):
    animate(joint, 'Hop', [(f, dict(rotation_euler=(0, -s * angle, 0)))
                           for f, angle in [(0, 0), (3, 0), (9, 1.12), (17, 0), (19, 0)]])

scene.frame_set(0)
out.parent.mkdir(exist_ok=True)
bpy.ops.export_scene.gltf(filepath=str(out), export_format='GLB', export_extras=True,
    export_texcoords=False, export_yup=True, export_skins=False, export_morph=False,
    export_animation_mode='NLA_TRACKS', export_force_sampling=True, export_frame_step=1)
data = out.read_bytes()
doc = json.loads(data[20:20 + struct.unpack_from('<I', data, 12)[0]])
clips = {a['name']: len(a['channels']) for a in doc['animations']}
print('Pip:', len(data), 'bytes', clips)
assert len(data) <= 600_000 and clips.keys() == {'Idle', 'Hop'}
for mat in doc['materials']:
    pbr = mat['pbrMetallicRoughness']
    assert pbr['metallicFactor'] == 0 and pbr.get('roughnessFactor', 1) == 1
    assert mat['extensions']['KHR_materials_specular']['specularFactor'] == 0
