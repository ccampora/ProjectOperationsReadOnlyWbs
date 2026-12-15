# Third-party notices

The [MIT license](LICENSE) applies to this project's original code and documentation.
It does not relicense Microsoft products, third-party packages, fonts, or icons.
Power Apps and Dynamics 365 services remain subject to their own terms and licensing.

## Runtime platform libraries

The PCF manifest declares React 16.14.0 and Fluent 9.46.2 as platform libraries.
Power Apps supplies these libraries; they are not bundled copies in the solution.
React DOM is also an external in the production PCF toolchain.

- React and React DOM: MIT, copyright Facebook, Inc. and its affiliates.
  Upstream: https://github.com/facebook/react
- Fluent UI React Components: MIT, copyright Microsoft Corporation.
  Upstream: https://github.com/microsoft/fluentui
  Fluent fonts and icons have separate terms: https://aka.ms/fluentui-assets-license

The MIT permission and warranty text is reproduced in [LICENSE](LICENSE). Retain
the above third-party copyright attributions and the applicable upstream license
texts when redistributing copies of those libraries. No fonts or icon asset
packages are intentionally included in this project's distribution.

## Build and development dependencies

The lockfile records exact npm package versions, integrity hashes, and available
license metadata. That metadata is an inventory aid, not a legal determination.
Dependencies are fetched from their package registries rather than committed here.

In particular, `pcf-scripts` and `pcf-start` use Microsoft license terms
(`SEE LICENSE IN LICENSE`), not this project's MIT license. Review their installed
LICENSE files before using or redistributing those tools. NuGet MSBuild tooling
also remains under its respective package terms. Do not distribute `node_modules`,
NuGet caches, or toolchain binaries as part of this project's release.

For each release, review changed dependencies and any generated
`bundle.js.LICENSE.txt` for newly bundled third-party code. Preserve required
license/NOTICE texts for anything newly redistributed; this file is not a blanket
clearance of future dependencies. Release artifacts include this notice and the
project license alongside the verified control-only ZIPs.
