# Changes to Previous and Circle are patch files

Previous and Circle stay at a fixed revision of their upstream sources, and every change we make to them is a patch file of its own in the kernel's repository, under `patches/previous/`, `patches/circle/` and `patches/circle-newlib/`, applied by the build. That keeps our difference from upstream small and visible, and a new upstream revision is taken by applying the patches to it again. Whether and when a patch is offered to Andreas Grabher or to rsta2 is decided by phranck case by case.
