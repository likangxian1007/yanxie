"""化学与材料环境自检：分子描述符（RDKit）、原子模拟（ASE）、晶体结构（pymatgen）、量子化学（PySCF）、轨迹分析（MDAnalysis）。"""

import os
import sys

sys.path.insert(0, os.environ.get("SRH_SELFTEST_LIB", "/opt/srh/selftest"))
from srh_selftest import SelfTest  # noqa: E402

t = SelfTest("chem")
t.imports(["rdkit", "ase", "pymatgen.core=pymatgen", "pyscf", "MDAnalysis=mdanalysis", "numpy", "matplotlib"])
t.kernel("python3", "from rdkit import Chem; print(Chem.MolFromSmiles('CCO').GetNumAtoms())", "3")

CURVE: list = []


@t.check("分子量、LogP 与 3D 构象（RDKit）")
def _():
    from rdkit import Chem
    from rdkit.Chem import AllChem, Crippen, Descriptors

    mol = Chem.AddHs(Chem.MolFromSmiles("CC(=O)Oc1ccccc1C(=O)O"))  # 阿司匹林
    mw = Descriptors.MolWt(mol)
    assert abs(mw - 180.16) < 0.05
    assert AllChem.EmbedMolecule(mol, randomSeed=42) == 0
    return f"阿司匹林 MW = {mw:.2f}，LogP = {Crippen.MolLogP(mol):.2f}"


@t.check("铜晶胞能量（ASE + EMT 势）")
def _():
    from ase.build import bulk
    from ase.calculators.emt import EMT

    cu = bulk("Cu", "fcc", a=3.6)
    cu.calc = EMT()
    return f"E = {cu.get_potential_energy():.4f} eV"


@t.check("晶体结构与空间群（pymatgen）")
def _():
    from pymatgen.core import Lattice, Structure
    from pymatgen.symmetry.analyzer import SpacegroupAnalyzer

    s = Structure(Lattice.cubic(4.12), ["Cs", "Cl"], [[0, 0, 0], [0.5, 0.5, 0.5]])
    sg = SpacegroupAnalyzer(s).get_space_group_symbol()
    assert sg == "Pm-3m"
    return f"CsCl 空间群 {sg}，密度 {s.density:.2f} g/cm³"


@t.check("H₂ 势能曲线（PySCF RHF/STO-3G）")
def _():
    from pyscf import gto, scf

    for d in (0.5, 0.6, 0.74, 0.9, 1.2, 1.6):
        mol = gto.M(atom=f"H 0 0 0; H 0 0 {d}", basis="sto-3g", verbose=0)
        CURVE.append((d, scf.RHF(mol).kernel()))
    e = dict(CURVE)[0.74]
    assert abs(e - (-1.117)) < 0.01
    return f"0.74 Å 处 E = {e:.4f} Hartree"


@t.check("构建体系并计算距离矩阵（MDAnalysis）")
def _():
    import MDAnalysis as mda
    import numpy as np
    from MDAnalysis.lib.distances import distance_array

    u = mda.Universe.empty(4, trajectory=True)
    u.atoms.positions = np.array([[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]], dtype=np.float32)
    d = distance_array(u.atoms.positions, u.atoms.positions)
    assert abs(d[0, 1] - 1) < 1e-6
    return f"{len(u.atoms)} 个原子，最大间距 {d.max():.3f} Å"


def draw(ax):
    if not CURVE:
        raise RuntimeError("势能曲线没有算出来")
    xs, ys = zip(*CURVE)
    ax.plot(xs, ys, marker="o", color="#3E63DD")
    ax.set_xlabel("键长（Å）")
    ax.set_ylabel("能量（Hartree）")


t.plot("化学环境自检：H₂ 势能曲线", draw)
t.finish()
