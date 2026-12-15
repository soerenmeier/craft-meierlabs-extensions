# Meier Labs Extensions for Craft CMS

## Overview

Meier Labs Extensions is a small plugin containing little tweaks and extensions for Craft CMS.

## Features

- Simpler Link field design
- Allow to ungroup Matrix field buttons
- Hide more ul and ol options in CKEditor
- Set cke font-size to 16px
- Soft hyphens: Ctrl+Shift+- inserts a soft hyphen in titles, plain text and CKEditor fields, pressed again next to one (or on a selection) it removes it again, existing ones get a small pink mark under the line while editing. The stored value is the plain U+00AD character, and slugs generated from a title ignore it

## Installation

Via the [Craft Plugin Store](https://plugins.craftcms.com/meierlabs-extensions?craft5) or the command-line:

```bash
composer require soerenmeier/meierlabs-extensions -w && php craft plugin/install meierlabs-extensions
```

## Contribute and Support

I am constantly looking to expand and improve Meier Labs Extensions. If you have a request for a new feature or any other suggestions, please feel free to open an issue on my GitHub repository.
