from tests.fake_comfy_api import install_fake_comfy_api


def pytest_configure():
    install_fake_comfy_api()
