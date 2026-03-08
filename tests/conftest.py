from tests.fake_comfy_api import install_fake_comfy_api

collect_ignore = ["__init__.py"]


def pytest_configure():
    install_fake_comfy_api()
