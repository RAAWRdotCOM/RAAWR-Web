"""Build compact, fixed-topology model poses from VocalTractLab's public API.

Usage: python scripts/build_vtl_pose_assets.py LIBRARY SPEAKER OUTPUT
The library must be built from VocalTractLabBackend-dev; see ANIMATION_PROGRESS.md.
"""
import ctypes as C
import json
import sys
import tempfile
from pathlib import Path

SHAPES = ['a', 'e', 'i', 'o', 'u', 'I', 'E', 'O', 'U', '@', '6', 'y', 'Y', '2', '9',
          'll-labial-closure(a)', 'll-dental-fricative(a)',
          'tt-dental-fricative(a)', 'tt-alveolar-closure(a)',
          'tt-alveolar-lateral(a)', 'tt-alveolar-fricative(a)',
          'tt-postalveolar-closure(a)', 'tt-postalveolar-fricative(a)', 'tb-palatal-fricative(i)',
          'tb-velar-closure(a)', 'tb-uvular-fricative(a)']
DERIVED_SHAPES = ['derived_close_back_unrounded', 'derived_close_central_unrounded']


def build(library, speaker, output):
    lib = C.CDLL(str(library))
    lib.vtlInitialize.argtypes = [C.c_char_p]
    if lib.vtlInitialize(bytes(str(speaker), 'utf8')):
        raise RuntimeError('Could not initialize VocalTractLab')
    try:
        integers = [C.c_int() for _ in range(5)]
        rate = C.c_double()
        assert lib.vtlGetConstants(*[C.byref(x) for x in integers], C.byref(rate)) == 0
        n, g = integers[2].value, integers[3].value
        all_shapes = SHAPES + DERIVED_SHAPES
        tract = (C.c_double * (n * len(all_shapes)))()
        lib.vtlGetTractParams.argtypes = [C.c_char_p, C.POINTER(C.c_double)]
        named_params = {}
        for i, name in enumerate(SHAPES):
            params = (C.c_double * n)()
            if lib.vtlGetTractParams(name.encode(), params):
                raise RuntimeError(f'Missing speaker shape: {name}')
            named_params[name] = list(params)
            for j, value in enumerate(params):
                tract[i * n + j] = value
        # Conservative experimental seeds: use the back-vowel or interpolated
        # tongue configuration with lip parameters from the unrounded /i/.
        # These are approximations, not validated IPA targets.
        names=C.create_string_buffer(10*n); descriptions=C.create_string_buffer(100*n); units=C.create_string_buffer(10*n)
        low=(C.c_double*n)(); high=(C.c_double*n)(); neutral=(C.c_double*n)()
        lib.vtlGetTractParamInfo.argtypes=[C.c_char_p,C.c_char_p,C.c_char_p,C.POINTER(C.c_double),C.POINTER(C.c_double),C.POINTER(C.c_double)]
        if lib.vtlGetTractParamInfo(names,descriptions,units,low,high,neutral): raise RuntimeError('Could not read parameter names')
        param_names=names.value.decode().strip().split('\t')
        if len(param_names)!=n or 'LP' not in param_names or 'LD' not in param_names: raise RuntimeError('Unexpected speaker parameters')
        lip_indices=[param_names.index('LP'),param_names.index('LD')]
        i_params,u_params=named_params['i'],named_params['u']
        derived=[u_params.copy(),[(a+b)/2 for a,b in zip(i_params,u_params)]]
        for params in derived:
            for j in lip_indices: params[j]=i_params[j]
        for i,params in enumerate(derived,start=len(SHAPES)):
            for j,value in enumerate(params): tract[i*n+j]=value
        glottis = (C.c_double * (g * len(all_shapes)))()
        surf, vert = (C.c_int * 1)(16), (C.c_int * 1)(335)
        lib.vtlTractSequenceToEmaAndMesh.argtypes = [C.POINTER(C.c_double), C.POINTER(C.c_double), C.c_int, C.c_int, C.c_int, C.c_int, C.POINTER(C.c_int), C.POINTER(C.c_int), C.c_char_p, C.c_char_p]
        with tempfile.TemporaryDirectory() as temp:
            status = lib.vtlTractSequenceToEmaAndMesh(tract, glottis, n, g, len(all_shapes), 1, surf, vert, temp.encode(), b'pose')
            if status:
                raise RuntimeError(f'VocalTractLab export failed: {status}')
            poses, expected_faces = {}, None
            for i, shape in enumerate(all_shapes):
                lines = (Path(temp) / 'pose-meshes' / f'pose{i}.obj').read_text().splitlines()
                vertices = [[round(float(v), 4) for v in line.split()[1:4]] for line in lines if line.startswith('v ')]
                faces, group = [], ''
                for line in lines:
                    if line.startswith('g '): group = line[2:]
                    if line.startswith('f '):
                        faces.append([group, *[int(part.split('/')[0]) - 1 for part in line.split()[1:]]])
                if expected_faces is not None and faces != expected_faces:
                    raise RuntimeError('VocalTractLab exported inconsistent topology')
                expected_faces = faces
                poses[shape] = vertices
            Path(output).write_text(json.dumps({'source': 'VocalTractLab JD3 speaker', 'poses': poses, 'faces': expected_faces}, separators=(',', ':')), encoding='utf8')
    finally:
        lib.vtlClose()


if __name__ == '__main__':
    if len(sys.argv) != 4: raise SystemExit(__doc__)
    build(*map(Path, sys.argv[1:]))
