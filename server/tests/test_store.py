from store import LocalStore, Store


class Shared:
    def __init__(self, broken=False):
        self.data, self.broken, self.calls = {}, broken, 0

    def get_many(self, keys):
        self.calls += 1
        if self.broken:
            raise OSError("offline")
        return {k: self.data[k] for k in keys if k in self.data}

    def put_many(self, values):
        self.calls += 1
        if self.broken:
            raise OSError("offline")
        self.data.update(values)


def test_work_done_elsewhere_is_fetched_once_and_then_local(tmp_path):
    shared = Shared()
    Store(LocalStore(tmp_path / "one"), shared).put_many({"k": {"v": 1}})
    other = Store(LocalStore(tmp_path / "two"), shared)
    assert other.get_many(["k", "missing"]) == {"k": {"v": 1}}
    calls = shared.calls
    assert other.get_many(["k"]) == {"k": {"v": 1}}
    assert shared.calls == calls


def test_a_shared_store_that_fails_stops_nothing_and_is_left_alone(tmp_path):
    shared = Shared(broken=True)
    store = Store(LocalStore(tmp_path), shared)
    store.put_many({"k": {"v": 1}})
    assert store.get_many(["k", "missing"]) == {"k": {"v": 1}}
    assert shared.calls == 1
