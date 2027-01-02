# Fedora COPR make_srpm entry point
# COPR invokes: make -f .copr/Makefile srpm outdir="<outdir>"

PKG_NAME := cinnamon-applet-fluent-tray-and-controls
SPEC := $(CURDIR)/$(PKG_NAME).spec
VERSION := $(shell sed -n 's/^Version:[[:space:]]*//p' "$(SPEC)" | head -n1)
outdir ?= $(CURDIR)/dist/rpm

.PHONY: srpm

srpm:
	mkdir -p "$(outdir)"
	@TMPDIR=$$(mktemp -d); \
	trap 'rm -rf "$$TMPDIR"' EXIT; \
	mkdir -p "$$TMPDIR/SOURCES" "$$TMPDIR/$(PKG_NAME)-$(VERSION)"; \
	tar -C "$(CURDIR)" \
		--exclude='./.git' \
		--exclude='./.git/*' \
		--exclude='./dist' \
		--exclude='./dist/*' \
		--exclude='./build' \
		--exclude='./build/*' \
		-cf - . | tar -C "$$TMPDIR/$(PKG_NAME)-$(VERSION)" -xf -; \
	tar -C "$$TMPDIR" -czf "$$TMPDIR/SOURCES/$(PKG_NAME)-$(VERSION).tar.gz" "$(PKG_NAME)-$(VERSION)"; \
	rpmbuild -bs "$(SPEC)" \
		--define "_topdir $$TMPDIR" \
		--define "_sourcedir $$TMPDIR/SOURCES" \
		--define "_srcrpmdir $(outdir)"
