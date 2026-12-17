# /// script
# requires-python = ">=3.11"
# dependencies = ["matplotlib", "numpy"]
# ///
"""Draw the 3D gradient descent figure of the article "Fabriquer un modèle de décision".

Two gradient descents are computed on the same loss surface from two nearby
starting points; they end in two different minima.

Usage, from the repository root:
    uv run apps/site/scripts/figures/gradient-descent-3d.py \
        apps/site/src/content/articles/fr/fabriquer-un-modele-de-decision/gradient-descent-3d.png
"""
import sys

import numpy as np, matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

def J(x, y):
    g = lambda cx, cy, s: np.exp(-((x-cx)**2 + (y-cy)**2) / (2*s*s))
    return 2.4*g(0.30,0.70,0.17) + 2.0*g(0.75,0.30,0.17) - 2.8*g(0.35,0.25,0.16) - 1.6*g(0.80,0.78,0.17)

def grad(x, y, h=1e-4):
    return (J(x+h,y)-J(x-h,y))/(2*h), (J(x,y+h)-J(x,y-h))/(2*h)

def descend(x, y, lr=0.004, steps=400):
    pts=[(x,y)]
    for _ in range(steps):
        gx,gy=grad(x,y); x,y=x-lr*gx,y-lr*gy; pts.append((x,y))
    return np.array(pts)

X,Y=np.meshgrid(np.linspace(0,1,160),np.linspace(0,1,160)); Z=J(X,Y)
fig=plt.figure(figsize=(9,5.6),dpi=160); ax=fig.add_subplot(projection="3d")
ax.plot_surface(X,Y,Z,cmap="turbo",rstride=2,cstride=2,linewidth=0,antialiased=True,alpha=0.92)
for start in [(0.36,0.52),(0.47,0.60)]:
    p=descend(*start)
    # keep ~8 visible steps, evenly spaced along the path length
    d=np.r_[0,np.cumsum(np.hypot(*np.diff(p,axis=0).T))]
    idx=[np.searchsorted(d,t) for t in np.linspace(0,d[-1],8)]
    q=p[np.clip(idx,0,len(p)-1)]
    zq=J(q[:,0],q[:,1])+0.06
    ax.plot(q[:,0],q[:,1],zq,color="black",lw=2.2,marker="*",ms=11,zorder=10)
ax.set_xlabel(r"$\theta_0$",fontsize=13,labelpad=8); ax.set_ylabel(r"$\theta_1$",fontsize=13,labelpad=8)
ax.set_zlabel(r"$J(\theta_0,\theta_1)$",fontsize=12,labelpad=6)
ax.view_init(elev=32,azim=-58); ax.set_box_aspect((1.25,1.25,0.7))
fig.subplots_adjust(left=0,right=0.96,top=1.05,bottom=0)
fig.savefig(sys.argv[1], facecolor="white", bbox_inches="tight", pad_inches=0.15)
